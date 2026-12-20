import fs from "node:fs";

// Punch holder and market-data updater.
//
// Holding time rules (per owner wallet, all token accounts summed):
//   - timer starts when total PUNCH balance goes from 0 to positive (buy OR transfer)
//   - receiving more, selling some, or sending some does NOT reset it
//   - timer ends when total balance reaches 0; a later receipt starts a new timer
//
// History comes from the Helius Parsed Events Scan API (mint-wide scan, oldest first).
// Every scanned transaction changes a running balance per owner. When the scan has
// reached the present, that running balance is compared with the real on-chain balance.
// Wallets that do not reconcile are re-scanned individually (wallet + mint scan, the
// documented way to get one wallet's PUNCH history). Nothing is marked "tracked"
// unless the history reconciles with the chain.

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = "2026-12-11T09:29:00Z";
const KEY = process.env.HELIUS_API_KEY;
const NOVICHECK_KEY = process.env.NOVICHECK_API_KEY;
const PUMPFOMO_KEY = process.env.PUMP_FOMO_API_KEY;

if (!KEY) throw new Error("HELIUS_API_KEY is not set");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const API = "https://api.helius.xyz/v0";
const SCAN_URL = `https://mainnet.helius-rpc.com/v1/parsed-events/scan?api-key=${KEY}`;
const STATE_FILE = "state.json";
const OUT_FILE = "holders.json";

const SCANNER_VERSION = 6;

// Run limits. Progress is saved, so a run that stops early simply resumes next time.
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 20) * 60000;
const MAX_SCAN_PAGES_PER_RUN = Number(process.env.MAX_SCAN_PAGES_PER_RUN || 1e9);
const MAX_REPAIRS_PER_RUN = Number(process.env.MAX_REPAIRS_PER_RUN || 300);
const REPAIR_MAX_PAGES_PER_WALLET = 60;
const RECENT_SIGNATURES_KEPT = 3000;
const SLOT_OVERLAP = 64;
const SAVE_EVERY_PAGES = 10;
const REQUEST_INTERVAL_MS = Number(process.env.REQUEST_INTERVAL_MS ?? 350);

const startedAt = Date.now();
const timeLeft = () => BUDGET_MS - (Date.now() - startedAt);

const EXCLUDE = new Set([
  ...(process.env.EXCLUDE_WALLETS || "")
    .split(",")
    .map(x => x.trim())
    .filter(Boolean),
  // Known non-human liquidity pool: Pump AMM.
  "FnMRwJWA9N4j4GjdXhvt2DHuS6XC4aCpfubrWbmSHmVT"
]);

const launchMs = Date.parse(LAUNCH);
const launchSeconds = Math.floor(launchMs / 1000);
const HOUR = 3600000;

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

// ---- Request pacing ----

let nextRequestAt = 0;

async function paceRequest() {
  const now = Date.now();
  const wait = Math.max(0, nextRequestAt - now);

  nextRequestAt = Math.max(now, nextRequestAt) + REQUEST_INTERVAL_MS;

  if (wait > 0) await sleep(wait);
}

async function getJson(url, opts = {}, tries = 6) {
  let lastError;

  for (let i = 0; i < tries; i++) {
    await paceRequest();

    let res;

    try {
      res = await fetch(url, {
        ...opts,
        signal: AbortSignal.timeout(60000)
      });
    } catch (err) {
      lastError = err;

      const delay = Math.min(2000 * (2 ** i), 30000);

      console.warn(
        `Request failed; retry ${i + 1}/${tries}:`,
        err.message
      );

      if (i < tries - 1) await sleep(delay);
      continue;
    }

    if (res.ok) return res.json();

    const status = res.status;
    const body = (await res.text()).slice(0, 300);

    lastError = new Error(`HTTP ${status}: ${body}`);

    if (status !== 429 && status < 500) {
      throw lastError;
    }

    const retryHeader = res.headers.get("retry-after");
    const retrySeconds = Number(retryHeader);
    const retryDate = retryHeader ? Date.parse(retryHeader) : NaN;

    const retryDelay =
      Number.isFinite(retrySeconds) && retrySeconds > 0
        ? retrySeconds * 1000
        : Number.isFinite(retryDate)
          ? Math.max(0, retryDate - Date.now())
          : 0;

    const delay = Math.max(
      retryDelay,
      Math.min(2000 * (2 ** i), 30000)
    );

    console.warn(
      `API error ${status}; retry ${i + 1}/${tries} in ${Math.ceil(delay / 1000)}s`
    );

    if (i < tries - 1) await sleep(delay);
  }

  throw lastError || new Error("API request failed");
}

const rpc = async (method, params) => {
  const response = await getJson(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params
    })
  });

  if (response.error) {
    throw new Error(JSON.stringify(response.error));
  }

  return response.result;
};

// ---- 1. Persistent state ----

let state = {
  newestSig: null,
  oldestSig: null,
  backfillDone: false,
  wallets: {},
  hourly: {},
  holdingHistory: {}
};

try {
  state = {
    ...state,
    ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  };
} catch {}

state.wallets ||= {};
state.hourly ||= {};
state.holdingHistory ||= {};
state.firstObserved ||= {};
state.tradeHistorySeen ||= {};
state.tradeHistoryScan ||= { before: null, done: false };
state.communityActivity ||= { initialized: false, wallets: {}, events: [] };
state.communityActivity.wallets ||= {};
state.communityActivity.events ||= [];

const save = () => {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
};

// Save progress if the workflow is cancelled or times out.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    try { save(); } catch {}
    process.exit(1);
  });
}

// ---- 2. Supply and decimals ----

const sup = await rpc("getTokenSupply", [MINT]);

const decimals = sup.value.decimals;
const supply = Number(sup.value.amount) / (10 ** decimals);

if (!Number.isFinite(supply) || supply <= 0) {
  throw new Error("Could not read valid token supply");
}

console.log("Supply", supply, "decimals", decimals);

// ---- 3. GeckoTerminal market data ----

const candles = new Map(
  Object.entries(state.candles || {}).map(
    ([timestamp, candle]) => [Number(timestamp), candle]
  )
);

let freshSpotPriceUsd = null;
let freshPriceSource = null;

try {
  const pools = await getJson(
    `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${MINT}/pools`
  );

  const pool = pools.data?.[0]?.attributes?.address;

  if (!pool) throw new Error("No pool found");

  try {
    const detail = await getJson(
      `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}?include=base_token,quote_token`
    );

    const attrs = detail.data?.attributes || {};
    const baseId = detail.data?.relationships?.base_token?.data?.id || "";
    const quoteId = detail.data?.relationships?.quote_token?.data?.id || "";

    const baseAddress = baseId.split("_").pop();
    const quoteAddress = quoteId.split("_").pop();

    const candidate = baseAddress === MINT
      ? Number(attrs.base_token_price_usd)
      : quoteAddress === MINT
        ? Number(attrs.quote_token_price_usd)
        : NaN;

    if (Number.isFinite(candidate) && candidate > 0) {
      freshSpotPriceUsd = candidate;
      freshPriceSource = "GeckoTerminal pool spot price";
    }
  } catch (err) {
    console.warn("Spot price unavailable:", err.message);
  }

  await sleep(2100);

  const oh = await getJson(
    `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/hour?aggregate=1&limit=1000&currency=usd`
  );

  for (const [ts, o, h, l, c] of oh.data.attributes.ohlcv_list) {
    const ms = ts * 1000;

    if (ms < Math.floor(launchMs / HOUR) * HOUR) continue;

    candles.set(ms, {
      o: o * supply,
      h: h * supply,
      l: l * supply,
      c: c * supply
    });
  }

  state.candles = Object.fromEntries(candles);
  state.priceUpdated = new Date().toISOString();
  state.pricePool = pool;
  state.freshSpotPriceUsd = freshSpotPriceUsd;
  state.priceSource =
    freshPriceSource || "GeckoTerminal latest hourly candle close";

  save();

  console.log("Candles refreshed", candles.size);

} catch (err) {
  console.warn("GeckoTerminal unavailable:", err.message);
}

// ---- 4. Existing swap tracking (unchanged) ----

function recordTradeEvent(wallet, net, ms, signature) {
  if (!wallet || !signature || state.tradeHistorySeen[signature]) return;
  state.tradeHistorySeen[signature] = true;
  const trading = state.wallets[wallet] ||= { first: null, bought: 0, sold: 0, buys: 0, sells: 0 };
  const candle = candles.get(Math.floor(ms / HOUR) * HOUR);
  const unitPriceUsd = Number.isFinite(candle?.c) && supply > 0 ? candle.c / supply : null;
  const tokens = Math.abs(net);
  if (net > 0) {
    trading.buyTokens = (trading.buyTokens || 0) + tokens;
    if (unitPriceUsd !== null) {
      trading.pricedBuyTokens = (trading.pricedBuyTokens || 0) + tokens;
      trading.buyCostUsd = (trading.buyCostUsd || 0) + tokens * unitPriceUsd;
    }
  } else {
    trading.sellEvents ||= [];
    trading.sellEvents.push({
      at: new Date(ms).toISOString(), tokens, unitPriceUsd,
      valueUsd: unitPriceUsd === null ? null : tokens * unitPriceUsd,
      signature
    });
    trading.sellEvents.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    trading.sellEvents = trading.sellEvents.slice(0, 20);
  }
}

function applyTx(tx) {
  const trader = tx.feePayer;

  if (!trader || EXCLUDE.has(trader)) return;

  let net = 0;

  for (const transfer of tx.tokenTransfers || []) {
    if (transfer.mint !== MINT) continue;

    if (transfer.toUserAccount === trader) {
      net += transfer.tokenAmount;
    }

    if (transfer.fromUserAccount === trader) {
      net -= transfer.tokenAmount;
    }
  }

  if (!net) return;

  const ms = tx.timestamp * 1000;
  const iso = new Date(ms).toISOString();

  const wallet = state.wallets[trader] ||= {
    first: null,
    bought: 0,
    sold: 0,
    buys: 0,
    sells: 0
  };

  recordTradeEvent(trader, net, ms, tx.signature);

  const hour = state.hourly[Math.floor(ms / HOUR) * HOUR] ||= {
    buys: 0,
    sells: 0
  };

  if (net > 0) {
    wallet.bought += net;
    wallet.buys++;
    hour.buys += net;

    if (!wallet.first || iso < wallet.first) {
      wallet.first = iso;
    }
  } else {
    wallet.sold += -net;
    wallet.sells++;
    hour.sells += -net;
  }
}

async function walk(before, stopSig, label) {
  let pages = 0;
  let count = 0;
  let newest = null;
  let last = before;
  let done = false;

  while (true) {
    const url =
      `${API}/addresses/${MINT}/transactions?api-key=${KEY}&type=SWAP&limit=100` +
      (last ? `&before=${last}` : "");

    const page = await getJson(url);

    if (!page.length) {
      done = true;
      break;
    }

    if (!newest) newest = page[0].signature;

    let hit = false;

    for (const tx of page) {
      if (
        tx.signature === stopSig ||
        tx.timestamp * 1000 < launchMs - HOUR
      ) {
        hit = true;
        break;
      }

      applyTx(tx);
      count++;
    }

    last = page[page.length - 1].signature;
    pages++;

    if (label === "forward") {
      state.newestSig = page[0].signature;
      save();
    }

    if (label === "backfill") {
      state.oldestSig = last;
      save();
    }

    if (pages % 10 === 0) {
      console.log(label, "pages", pages, "swaps", count);
    }

    if (hit) {
      done = true;
      break;
    }
  }

  console.log(label, "finished", { pages, swaps: count, done });

  return { newest, last, done };
}

// One-time replay of swap history to build approximate buy cost and timestamped
// sell records. Hourly candle closes provide estimates, not exact execution prices.
async function backfillTradeHistory() {
  const scan = state.tradeHistoryScan ||= { before: null, done: false };
  if (scan.done) return;
  let pages = 0;
  while (!scan.done) {
    const url = API + "/addresses/" + MINT + "/transactions?api-key=" + KEY + "&type=SWAP&limit=100" +
      (scan.before ? "&before=" + scan.before : "");
    const page = await getJson(url);
    if (!page.length) {
      scan.done = true;
      save();
      break;
    }
    let hitLaunch = false;
    for (const tx of page) {
      if (tx.timestamp * 1000 < launchMs - HOUR) { hitLaunch = true; break; }
      const trader = tx.feePayer;
      if (!trader || EXCLUDE.has(trader)) continue;
      let net = 0;
      for (const transfer of tx.tokenTransfers || []) {
        if (transfer.mint !== MINT) continue;
        if (transfer.toUserAccount === trader) net += transfer.tokenAmount;
        if (transfer.fromUserAccount === trader) net -= transfer.tokenAmount;
      }
      if (net) recordTradeEvent(trader, net, tx.timestamp * 1000, tx.signature);
    }
    scan.before = page[page.length - 1].signature;
    pages++;
    if (hitLaunch || page.length < 100) scan.done = true;
    save();
    if (pages % 10 === 0) console.log("Trade history backfill pages:", pages, "| complete:", scan.done);
  }
  console.log("Trade history backfill complete:", scan.done);
}
await backfillTradeHistory();

if (state.newestSig) {
  const result = await walk(null, state.newestSig, "forward");

  if (result.newest && result.done) {
    state.newestSig = result.newest;
  }

  save();
}

if (!state.backfillDone) {
  const result = await walk(state.oldestSig, null, "backfill");

  if (!state.newestSig && result.newest) {
    state.newestSig = result.newest;
  }

  state.oldestSig = result.last;
  state.backfillDone = result.done;

  save();
}

console.log("Swap backfill complete:", state.backfillDone);

// ---- 5. Current balances (all token accounts of an owner are summed) ----

// Raw integer units are used for every balance comparison so that
// reconciliation is exact. Max supply x 10^6 is far below 2^53.

async function readCurrentBalances() {
  const raw = {};

  for (let page = 1; ; page++) {
    const result = await rpc("getTokenAccounts", {
      mint: MINT,
      page,
      limit: 1000
    });

    if (!result.token_accounts?.length) break;

    for (const account of result.token_accounts) {
      raw[account.owner] =
        (raw[account.owner] || 0) + Number(account.amount);
    }
  }

  return raw;
}

let balancesRaw = await readCurrentBalances();

const holdersFrom = raw =>
  Object.entries(raw).filter(
    ([wallet, balance]) => balance > 0 && !EXCLUDE.has(wallet)
  );

let holdersNow = holdersFrom(balancesRaw);

console.log("Current positive-balance holders:", holdersNow.length);

// Conservative fallback clock: the first time this updater saw the wallet holding.
const observedNow = new Date().toISOString();
for (const [wallet] of holdersNow) {
  state.firstObserved[wallet] ||= observedNow;
}

// ---- 6. Holding history ----

const EMPTY_SCAN = () => ({
  paginationToken: null,
  range: null,
  caughtUp: false,
  caughtUpAt: null,
  resume: null,
  scannedThrough: null,
  pagesProcessed: 0,
  transactionsProcessed: 0,
  recent: []
});

if (state.holdingScannerVersion !== SCANNER_VERSION) {
  // Keep earlier results for reference, but do not reuse them: they did not
  // record per-wallet balances, so they cannot be reconciled with the chain.
  if (state.punchHoldingScan) {
    const { seenSignatures, ...rest } = state.punchHoldingScan;
    state.legacyScanSummary = {
      ...rest,
      seenSignatureCount: (seenSignatures || []).length
    };
  }

  state.legacyHoldingHistory = {
    ...(state.legacyHoldingHistory || {}),
    ...(state.holdingHistory || {})
  };

  state.holdingHistory = {};
  state.punchHoldingScan = EMPTY_SCAN();
  state.holdingScannerVersion = SCANNER_VERSION;

  save();

  console.log("Initialised holding scan, scanner version", SCANNER_VERSION);
}

state.holdingHistory ||= {};
state.punchHoldingScan ||= EMPTY_SCAN();

const scan = state.punchHoldingScan;
scan.recent ||= [];

function getOwnerBalances(entries) {
  const result = {};

  for (const entry of entries || []) {
    if (entry.mint !== MINT || !entry.owner) continue;

    const rawAmount = Number(entry.uiTokenAmount?.amount || 0);

    result[entry.owner] = (result[entry.owner] || 0) + rawAmount;
  }

  return result;
}

// Applies one balance change to a history record.
//   before/after are the owner's total raw balances around the transaction.
function applyBalanceChange(record, before, after, iso) {
  if (before > 0 && !record.firstHeld) {
    // The wallet already held tokens, but we never saw the balance start.
    // This is the earliest evidence we have, so it is an upper bound only.
    record.firstHeld = iso;
    record.evidence = "inferred";
  }

  if (before <= 0 && after > 0) {
    record.firstHeld = iso;
    record.evidence = "transition";
  } else if (before > 0 && after <= 0) {
    record.firstHeld = null;
    record.evidence = null;
  }

  record.bal = (record.bal || 0) + (after - before);
}

function txBlockTime(tx) {
  const blockTime = tx.parsed?.blockTime ?? tx.blockTime;

  if (!blockTime) {
    throw new Error(`Missing blockTime for transaction ${tx.signature}`);
  }

  return Number(blockTime);
}

function txTimeIso(tx) {
  return new Date(txBlockTime(tx) * 1000).toISOString();
}

// ---- 6-flow. Airdrop flow ledger (lifetime in / out per owner) ----
//
// Used by the Airdrop section. Per owner wallet, all token accounts summed:
//   inRaw / outRaw  total raw PUNCH received / sent (buys AND transfers)
//   firstIn         time of the first balance increase ever seen
//   txs             number of balance-changing transactions
//
// The ledger is split by block time so nothing is ever counted twice:
//   - the live mint-wide scan counts transactions with blockTime  > flow.boundary
//   - a one-off backfill counts transactions with blockTime      <= flow.boundary
// A fresh install has boundary 0 and needs no backfill. An install that already
// had scan progress when this feature arrived gets boundary = "now" once, and the
// backfill fills in everything up to that moment. No holding-scan data is touched.

state.flowLedger ||= {};
state.ownerKind ||= {};

if (!state.flow) {
  const hadProgress = (state.punchHoldingScan?.pagesProcessed || 0) > 0;

  state.flow = {
    version: 1,
    boundary: hadProgress ? Math.floor(Date.now() / 1000) : 0,
    backfillDone: !hadProgress,
    token: null,
    pages: 0,
    scannedThrough: null
  };

  save();

  console.log(
    "Airdrop flow ledger initialised.",
    hadProgress ? "Backfill needed up to block time " + state.flow.boundary : "No backfill needed."
  );
}

function applyFlow(wallet, before, after, iso) {
  const f = state.flowLedger[wallet] ||= {
    inRaw: 0,
    outRaw: 0,
    firstIn: null,
    txs: 0
  };

  if (after > before) {
    f.inRaw += after - before;
    if (!f.firstIn || iso < f.firstIn) f.firstIn = iso;
  } else {
    f.outRaw += before - after;
  }

  f.txs++;
}

function txMeta(tx) {
  const meta = tx.rawTransaction?.meta;

  if (!meta) {
    throw new Error(`Missing transaction metadata for ${tx.signature}`);
  }

  return meta;
}

function parseToken(token) {
  const slot = Number(String(token).split(":")[0]);
  return Number.isFinite(slot) ? slot : null;
}

function scanBody(address, range, paginationToken) {
  const body = {
    address,

    match: {
      mints: [
        { mint: MINT }
      ]
    },

    tokenAccounts: "balanceChanged",

    sortOrder: "asc",
    status: "succeeded",
    commitment: "finalized",
    returnShape: "transactions",
    rawTransaction: "json",

    limit: 100,

    budget: {
      maxScannedTransactions: 10000
    }
  };

  if (range.slot != null) body.slot = { gte: range.slot };
  else body.time = { gte: range.time };

  if (paginationToken) body.paginationToken = paginationToken;

  return body;
}

const postScan = body =>
  getJson(SCAN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });

// ---- 6a. Mint-wide scan, oldest first, resumable ----

async function runGlobalScan() {
  let pagesThisRun = 0;
  let lastToken = scan.paginationToken;
  let lastSlot = lastToken ? parseToken(lastToken) : null;

  while (timeLeft() > 60000 && pagesThisRun < MAX_SCAN_PAGES_PER_RUN) {
    if (!scan.paginationToken) {
      // Start a pass: first pass from launch, later passes from where the last one ended.
      scan.range = scan.resume?.slot != null
        ? { slot: Math.max(0, scan.resume.slot - SLOT_OVERLAP) }
        : scan.resume?.blockTime != null
          ? { time: Math.max(launchSeconds, scan.resume.blockTime - 120) }
          : { time: launchSeconds };
    }

    const response = await postScan(
      scanBody(MINT, scan.range, scan.paginationToken)
    );

    if (response.error) {
      throw new Error(JSON.stringify(response.error));
    }

    const transactions = response.data || [];

    if (!Array.isArray(transactions)) {
      throw new Error("Helius returned an unexpected scan data format");
    }

    const recentSet = new Set(scan.recent);
    let applied = 0;

    for (const tx of transactions) {
      if (!tx.signature || recentSet.has(tx.signature)) continue;

      const meta = txMeta(tx);
      const iso = txTimeIso(tx);

      if (!meta.err) {
        const before = getOwnerBalances(meta.preTokenBalances);
        const after = getOwnerBalances(meta.postTokenBalances);

        for (const wallet of new Set([
          ...Object.keys(before),
          ...Object.keys(after)
        ])) {
          if (EXCLUDE.has(wallet)) continue;

          const b = before[wallet] || 0;
          const a = after[wallet] || 0;

          if (a === b) continue;

          const record = state.holdingHistory[wallet] ||= {
            firstHeld: null,
            evidence: null,
            bal: 0
          };

          applyBalanceChange(record, b, a, iso);

          // Lifetime flow for the Airdrop section (newer than the backfill boundary only).
          if (txBlockTime(tx) > state.flow.boundary) {
            applyFlow(wallet, b, a, iso);
          }
        }
      }

      recentSet.add(tx.signature);
      scan.recent.push(tx.signature);
      applied++;
    }

    if (scan.recent.length > RECENT_SIGNATURES_KEPT) {
      scan.recent = scan.recent.slice(-RECENT_SIGNATURES_KEPT);
    }

    scan.transactionsProcessed += applied;
    scan.pagesProcessed++;
    pagesThisRun++;

    const through = response.scan?.scannedThrough;
    if (through) {
      scan.scannedThrough = {
        slot: through.slot ?? null,
        blockTime: through.blockTime ?? null
      };
    }

    const nextToken = response.paginationToken || null;
    const stoppedOn = response.scan?.stoppedOn;

    console.log(
      "Global scan page", scan.pagesProcessed,
      "| returned", transactions.length,
      "| applied", applied,
      "| total", scan.transactionsProcessed,
      "| scanned through",
      through?.blockTime
        ? new Date(through.blockTime * 1000).toISOString()
        : "n/a",
      "| credits", response.scan?.creditsCharged,
      "| stopped on", stoppedOn
    );

    if (nextToken) {
      // Cursor safety: it must change and must never move backwards.
      const slot = parseToken(nextToken);

      if (nextToken === lastToken) {
        throw new Error(`Scan returned the same pagination token twice: ${nextToken}`);
      }

      if (slot != null && lastSlot != null && slot < lastSlot) {
        throw new Error(`Scan cursor moved backwards: ${lastToken} -> ${nextToken}`);
      }

      lastToken = nextToken;
      lastSlot = slot;
      scan.paginationToken = nextToken;
    } else {
      if (stoppedOn !== "windowEnd") {
        throw new Error(
          `Scan ended without a continuation token. stoppedOn=${stoppedOn}`
        );
      }

      // Reached the present. The next run continues from here.
      scan.paginationToken = null;
      scan.range = null;
      scan.caughtUp = true;
      scan.caughtUpAt = new Date().toISOString();

      if (scan.scannedThrough?.slot != null || scan.scannedThrough?.blockTime != null) {
        scan.resume = {
          slot: scan.scannedThrough.slot,
          blockTime: scan.scannedThrough.blockTime
        };
      }

      save();
      break;
    }

    if (pagesThisRun % SAVE_EVERY_PAGES === 0) save();
  }

  save();
}

await runGlobalScan();

// A scan that stopped early has not reached the present yet.
const scanCaughtUpThisRun =
  scan.caughtUp && !scan.paginationToken;

if (scanCaughtUpThisRun) {
  // Refresh balances so reconciliation compares like with like.
  balancesRaw = await readCurrentBalances();
  holdersNow = holdersFrom(balancesRaw);

  for (const [wallet] of holdersNow) {
    state.firstObserved[wallet] ||= observedNow;
  }

  console.log("Holders after scan:", holdersNow.length);
} else {
  console.log(
    "Global holding scan paused. It resumes on the next run.",
    "Pages so far:", scan.pagesProcessed,
    "| transactions:", scan.transactionsProcessed
  );
}

// ---- 6a-2. One-off flow backfill (airdrop data for history before this feature) ----
//
// Same scan, same body, same cursor safety as the mint-wide scan. It only counts
// transactions with blockTime <= flow.boundary, and stops once it is clearly past it.

async function runFlowBackfill() {
  const fb = state.flow;

  if (fb.backfillDone) return;

  let lastToken = fb.token;
  let lastSlot = lastToken ? parseToken(lastToken) : null;
  let pagesThisRun = 0;

  while (!fb.backfillDone && timeLeft() > 60000) {
    const response = await postScan(
      scanBody(MINT, { time: launchSeconds }, fb.token)
    );

    if (response.error) {
      throw new Error(JSON.stringify(response.error));
    }

    const transactions = response.data || [];

    if (!Array.isArray(transactions)) {
      throw new Error("Helius returned an unexpected scan data format");
    }

    let pastBoundary = false;
    let counted = 0;

    for (const tx of transactions) {
      if (!tx.signature) continue;

      const blockTime = txBlockTime(tx);

      if (blockTime > fb.boundary + 300) pastBoundary = true;
      if (blockTime > fb.boundary) continue;

      const meta = txMeta(tx);
      if (meta.err) continue;

      const iso = new Date(blockTime * 1000).toISOString();
      const before = getOwnerBalances(meta.preTokenBalances);
      const after = getOwnerBalances(meta.postTokenBalances);

      for (const wallet of new Set([
        ...Object.keys(before),
        ...Object.keys(after)
      ])) {
        if (EXCLUDE.has(wallet)) continue;

        const b = before[wallet] || 0;
        const a = after[wallet] || 0;

        if (a === b) continue;

        applyFlow(wallet, b, a, iso);
      }

      counted++;
    }

    fb.pages++;
    pagesThisRun++;

    const through = response.scan?.scannedThrough;
    if (through?.blockTime) fb.scannedThrough = through.blockTime;

    const nextToken = response.paginationToken || null;
    const stoppedOn = response.scan?.stoppedOn;

    console.log(
      "Flow backfill page", fb.pages,
      "| returned", transactions.length,
      "| counted", counted,
      "| scanned through",
      through?.blockTime ? new Date(through.blockTime * 1000).toISOString() : "n/a",
      "| credits", response.scan?.creditsCharged
    );

    if (pastBoundary) {
      fb.backfillDone = true;
      fb.token = null;
      save();
      break;
    }

    if (nextToken) {
      const slot = parseToken(nextToken);

      if (nextToken === lastToken) {
        throw new Error(`Flow backfill returned the same pagination token twice: ${nextToken}`);
      }

      if (slot != null && lastSlot != null && slot < lastSlot) {
        throw new Error(`Flow backfill cursor moved backwards: ${lastToken} -> ${nextToken}`);
      }

      lastToken = nextToken;
      lastSlot = slot;
      fb.token = nextToken;
    } else {
      if (stoppedOn !== "windowEnd") {
        throw new Error(`Flow backfill ended without a token. stoppedOn=${stoppedOn}`);
      }

      fb.backfillDone = true;
      fb.token = null;
      save();
      break;
    }

    if (pagesThisRun % SAVE_EVERY_PAGES === 0) save();
  }

  save();
}

// Hands-off for the mint-wide scan: only run the backfill once the live scan
// has caught up, so tiers always get priority over airdrop data.
if (scan.caughtUp && !scan.paginationToken) {
  await runFlowBackfill();
} else if (!state.flow.backfillDone) {
  console.log("Flow backfill waits until the holding scan has caught up.");
}

// ---- 6b. Reconcile with the chain and repair single wallets ----

const reconcile = {
  matched: 0,
  mismatched: 0,
  noEvidence: 0,
  repaired: 0,
  repairFailed: 0,
  repairPending: 0
};

async function repairWallet(wallet, record) {
  const live = balancesRaw[wallet] || 0;

  const rep = record.rep ||= {
    token: null,
    pages: 0,
    bal: 0,
    firstHeld: null,
    evidence: null,
    done: false
  };

  const range = { time: launchSeconds };
  let lastToken = rep.token;

  while (!rep.done && timeLeft() > 60000) {
    if (rep.pages >= REPAIR_MAX_PAGES_PER_WALLET) {
      record.repairFailed = "too-much-history";
      rep.done = true;
      break;
    }

    const response = await postScan(
      scanBody(wallet, range, rep.token)
    );

    if (response.error) {
      throw new Error(JSON.stringify(response.error));
    }

    const transactions = response.data || [];

    for (const tx of transactions) {
      const meta = txMeta(tx);
      if (meta.err) continue;

      const b = getOwnerBalances(meta.preTokenBalances)[wallet] || 0;
      const a = getOwnerBalances(meta.postTokenBalances)[wallet] || 0;

      if (a === b) continue;

      applyBalanceChange(rep, b, a, txTimeIso(tx));
    }

    rep.pages++;

    const nextToken = response.paginationToken || null;
    const stoppedOn = response.scan?.stoppedOn;

    if (nextToken) {
      if (nextToken === lastToken) {
        throw new Error(`Wallet scan repeated token for ${wallet}`);
      }

      lastToken = nextToken;
      rep.token = nextToken;
      continue;
    }

    if (stoppedOn !== "windowEnd") {
      throw new Error(
        `Wallet scan ended without a token for ${wallet}. stoppedOn=${stoppedOn}`
      );
    }

    rep.token = null;
    rep.done = true;
  }

  if (!rep.done) return false;

  record.repairedAt = new Date().toISOString();

  if (!record.repairFailed && rep.bal === live && rep.firstHeld) {
    // record.bal is left alone: it belongs to the mint-wide scan, which is still
    // moving forward and will apply any newer transactions itself.
    record.firstHeld = rep.firstHeld;
    record.evidence = "transition";
    record.verified = true;
    record.verifiedLive = live;
    delete record.repairFailed;
    delete record.failedLive;
    delete record.rep;
    return true;
  }

  record.repairFailed ||= "did-not-reconcile";
  record.failedLive = live;
  record.verified = false;
  delete record.rep;
  return true;
}

if (scanCaughtUpThisRun) {
  let repairsThisRun = 0;

  for (const [wallet] of holdersNow) {
    const record = state.holdingHistory[wallet] ||= {
      firstHeld: null,
      evidence: null,
      bal: 0
    };

    const live = balancesRaw[wallet] || 0;
    const matches = record.bal === live;

    // A failed repair is retried when the wallet's balance has changed since,
    // or after 24 hours. Wallets with too much history are not retried.
    if (
      record.repairFailed === "did-not-reconcile" &&
      (record.failedLive !== live ||
        Date.now() - Date.parse(record.repairedAt || 0) > 24 * HOUR)
    ) {
      delete record.repairFailed;
      delete record.rep;
    }

    // Verified by a single-wallet scan and the balance has not moved since.
    if (record.verified && record.repairedAt && record.verifiedLive === live) {
      reconcile.matched++;
      continue;
    }

    if (matches && record.firstHeld && record.evidence === "transition") {
      record.verified = true;
      record.mismatchRuns = 0;
      reconcile.matched++;
      continue;
    }

    if (!record.firstHeld) reconcile.noEvidence++;
    else reconcile.mismatched++;

    record.verified = false;
    record.mismatchRuns = matches ? 0 : (record.mismatchRuns || 0) + 1;

    // Wallets with no evidence are repaired straight away. Balance mismatches
    // must persist for two runs, so ordinary trades made while the scan was
    // finishing do not trigger needless repairs.
    const due = !record.firstHeld || record.mismatchRuns >= 2 || record.evidence === "inferred";

    if (!due || record.repairFailed) continue;

    if (repairsThisRun >= MAX_REPAIRS_PER_RUN || timeLeft() < 60000) {
      reconcile.repairPending++;
      continue;
    }

    repairsThisRun++;

    const finished = await repairWallet(wallet, record);

    if (finished && record.verified) {
      reconcile.repaired++;
    } else if (finished) {
      reconcile.repairFailed++;
    } else {
      reconcile.repairPending++;
    }

    if (repairsThisRun % 25 === 0) save();
  }

  save();

  console.log("Reconciliation:", JSON.stringify(reconcile));
}

// ---- 6c. Owner kind: normal wallet or program-owned (pool, curve, locker) ----
//
// An owner whose account is owned by the System Program is a normal wallet.
// Anything else (AMM pool, bonding curve, vesting/locker PDA) is not eligible for
// airdrops. Results are cached in state.ownerKind; "program" and "wallet" are kept,
// "empty" (account not found) is re-checked on later runs.

const SYSTEM_PROGRAM = "11111111111111111111111111111111";

async function classifyOwners(wallets) {
  const todo = wallets.filter(
    wallet => !state.ownerKind[wallet] || state.ownerKind[wallet] === "empty"
  );

  for (let i = 0; i < todo.length; i += 100) {
    if (timeLeft() < 30000) break;

    const chunk = todo.slice(i, i + 100);

    try {
      const result = await rpc("getMultipleAccounts", [
        chunk,
        { encoding: "base64", dataSlice: { offset: 0, length: 0 } }
      ]);

      result.value.forEach((account, j) => {
        state.ownerKind[chunk[j]] = account
          ? (account.owner === SYSTEM_PROGRAM ? "wallet" : "program")
          : "empty";
      });
    } catch (err) {
      console.warn("Owner classification failed:", err.message);
      break;
    }
  }

  save();
}

await classifyOwners(holdersNow.map(([wallet]) => wallet));

// ---- 6d. NoviCheck public wallet labels ----
// Cached for 24 hours. The trial allows 2,000 checks/day; current holder
// count is below that, and requests contain at most 100 wallets each.
state.novicheckMetadata ||= {};
const NOVICHECK_REFRESH_MS = 24 * 60 * 60 * 1000;
const NOVICHECK_BATCH_SIZE = 100;

async function refreshNoviCheckMetadata(wallets) {
  if (!NOVICHECK_KEY) {
    console.log("NoviCheck metadata skipped: NOVICHECK_API_KEY is not configured");
    return;
  }
  const now = Date.now();
  const due = [...new Set(wallets)].filter(wallet => {
    const cached = state.novicheckMetadata[wallet];
    const checkedAt = cached?.checkedAt ? Date.parse(cached.checkedAt) : NaN;
    return !Number.isFinite(checkedAt) || now - checkedAt >= NOVICHECK_REFRESH_MS;
  });
  console.log("NoviCheck wallets due:", due.length, "| daily trial allowance: 2000");
  for (let i = 0; i < due.length; i += NOVICHECK_BATCH_SIZE) {
    if (timeLeft() < 45000) {
      console.warn("NoviCheck metadata paused: not enough workflow time; remaining wallets will resume next run");
      break;
    }
    const chunk = due.slice(i, i + NOVICHECK_BATCH_SIZE);
    const params = new URLSearchParams({ wallets: chunk.join(",") });
    try {
      const result = await getJson(
        `https://novicheck.com/api/v1/check?${params.toString()}`,
        { headers: { "X-API-Key": NOVICHECK_KEY } }
      );
      if (!Array.isArray(result?.results)) throw new Error("Unexpected NoviCheck response: results array missing");
      const checkedAt = new Date().toISOString();
      const byWallet = new Map(result.results.filter(item => item && typeof item.wallet === "string").map(item => [item.wallet, item]));
      for (const address of chunk) {
        const item = byWallet.get(address);
        const labels = Array.isArray(item?.labels) ? item.labels.filter(label => label && typeof label.id === "string").map(label => ({
          id: label.id,
          count: Number.isFinite(Number(label.count)) ? Number(label.count) : null,
          days: Number.isFinite(Number(label.days)) ? Number(label.days) : null,
          evidence: label.evidence && typeof label.evidence === "object" ? label.evidence : null
        })) : [];
        state.novicheckMetadata[address] = { listed: Boolean(item?.listed), live: Boolean(item?.live), labels, listDate: result.list_date || null, checkedAt };
      }
      save();
      console.log(`NoviCheck checked ${Math.min(i + chunk.length, due.length)}/${due.length} due wallets`);
    } catch (err) {
      console.warn("NoviCheck metadata batch failed:", err.message);
      break;
    }
  }
  save();
}

await refreshNoviCheckMetadata(holdersNow.map(([wallet]) => wallet));

// ---- 6e. PumpFomo public profile reverse lookup ----
state.pumpFomoMetadata ||= {};
const PUMPFOMO_FOUND_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
const PUMPFOMO_MISS_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
const PUMPFOMO_BATCH_MAX = 5;
const PUMPFOMO_MAX_PER_RUN = 100;

function pumpFomoProfiles(value) {
  const clean = list => Array.isArray(list) ? list.slice(0, 5).map(profile => ({
    handle: typeof profile?.handle === "string" ? profile.handle.slice(0, 100) : null,
    displayName: typeof profile?.displayName === "string" ? profile.displayName.slice(0, 120) : null,
    role: typeof profile?.role === "string" ? profile.role.slice(0, 40) : null
  })).filter(profile => profile.handle || profile.displayName) : [];
  return { pump: clean(value?.pump), fomo: clean(value?.fomo) };
}

async function refreshPumpFomoMetadata(entries) {
  if (!PUMPFOMO_KEY) {
    console.log("PumpFomo lookup skipped: PUMP_FOMO_API_KEY is not configured");
    return;
  }
  const month = new Date().toISOString().slice(0, 7);
  const now = Date.now();
  const due = entries.slice().sort((a, b) => b[1] - a[1]).filter(([wallet]) => {
    const cached = state.pumpFomoMetadata[wallet];
    if (!cached) return true;
    if (cached.status === "limited") return cached.limitedMonth !== month;
    const checkedAt = Date.parse(cached.checkedAt || "");
    if (!Number.isFinite(checkedAt)) return true;
    const ttl = cached.status === "found" ? PUMPFOMO_FOUND_REFRESH_MS : PUMPFOMO_MISS_REFRESH_MS;
    return now - checkedAt >= ttl;
  }).slice(0, PUMPFOMO_MAX_PER_RUN);

  console.log("PumpFomo wallets due:", due.length, "| max this run:", PUMPFOMO_MAX_PER_RUN);
  let creditsRemaining = null;
  let checked = 0;

  for (let i = 0; i < due.length;) {
    if (timeLeft() < 45000) break;
    const safeBatch = creditsRemaining == null
      ? PUMPFOMO_BATCH_MAX
      : Math.min(PUMPFOMO_BATCH_MAX, Math.floor(creditsRemaining / 500));
    if (safeBatch < 1) {
      console.log("PumpFomo lookup paused: fewer than 500 credits remain");
      break;
    }
    const chunk = due.slice(i, i + safeBatch).map(([wallet]) => wallet);
    await sleep(600);
    try {
      const response = await fetch("https://api.pumpfomo.com/v1/wallets/batch", {
        method: "POST",
        headers: { "authorization": "Bearer " + PUMPFOMO_KEY, "content-type": "application/json" },
        body: JSON.stringify({ addresses: chunk }),
        signal: AbortSignal.timeout(30000)
      });
      const remainingHeader = response.headers.get("x-credits-remaining");
      if (remainingHeader != null && Number.isFinite(Number(remainingHeader))) creditsRemaining = Number(remainingHeader);
      const bodyText = await response.text();
      let payload = {};
      try { payload = bodyText ? JSON.parse(bodyText) : {}; } catch { throw new Error("PumpFomo returned invalid JSON"); }
      if (!response.ok) {
        const apiError = payload?.error?.message || payload?.error?.code || bodyText.slice(0, 200);
        if (response.status === 402) {
          console.warn("PumpFomo lookup paused by plan limits:", apiError);
          break;
        }
        throw new Error("HTTP " + response.status + ": " + apiError);
      }
      const data = payload?.data || {};
      const results = data.results && typeof data.results === "object" ? data.results : {};
      const notFound = new Set(Array.isArray(data.notFound) ? data.notFound : []);
      const limited = new Set(Array.isArray(data.limited) ? data.limited : []);
      const checkedAt = new Date().toISOString();

      for (const address of chunk) {
        const match = results[address] || results[address.toLowerCase()];
        if (match) {
          const profiles = pumpFomoProfiles(match);
          state.pumpFomoMetadata[address] = {
            status: profiles.pump.length || profiles.fomo.length ? "found" : "no_profile",
            pump: profiles.pump, fomo: profiles.fomo, checkedAt
          };
        } else if (notFound.has(address)) {
          state.pumpFomoMetadata[address] = { status: "not_found", pump: [], fomo: [], checkedAt };
        } else if (limited.has(address)) {
          state.pumpFomoMetadata[address] = { status: "limited", limitedMonth: month, pump: [], fomo: [] };
        }
      }
      save();
      checked += chunk.length;
      i += chunk.length;
      console.log("PumpFomo checked " + checked + "/" + due.length + "; credits remaining: " + (creditsRemaining == null ? "not reported" : creditsRemaining));
      if (creditsRemaining == null) {
        console.warn("PumpFomo credit balance was not reported; stopping after one batch");
        break;
      }
    } catch (err) {
      console.warn("PumpFomo lookup batch failed:", err.message);
      break;
    }
  }
  save();
}

await refreshPumpFomoMetadata(holdersNow);

const kindCounts = { wallet: 0, program: 0, empty: 0, unknown: 0 };

for (const [wallet] of holdersNow) {
  kindCounts[state.ownerKind[wallet] || "unknown"]++;
}

console.log("Owner kinds:", JSON.stringify(kindCounts));

// ---- 7. Market price ----

const latestCandle = [...candles.entries()]
  .sort((a, b) => b[0] - a[0])[0];

const marketCapUsd = latestCandle?.[1]?.c;

const candlePriceUsd =
  Number.isFinite(marketCapUsd) && supply > 0
    ? marketCapUsd / supply
    : null;

const priceUsd =
  Number.isFinite(state.freshSpotPriceUsd) &&
  state.freshSpotPriceUsd > 0
    ? state.freshSpotPriceUsd
    : candlePriceUsd;

const priceSource =
  Number.isFinite(state.freshSpotPriceUsd) &&
  state.freshSpotPriceUsd > 0
    ? (state.priceSource || "GeckoTerminal pool spot price")
    : "GeckoTerminal latest hourly candle close";

const priceUpdated = state.priceUpdated || null;

// ---- 8. Tier calculation ----

function getTier(firstHeld) {
  if (!firstHeld) return null;

  const heldAt = Date.parse(firstHeld);

  if (!Number.isFinite(heldAt)) return null;

  const hours = (Date.now() - heldAt) / HOUR;

  if (hours < 24) return "Leaf";
  if (hours < 96) return "Banana";
  if (hours <= 168) return "Plush";

  return "Diamond";
}

// ---- 9. Build complete current holder list ----
//
// holdingStatus:
//   tracked      start of the current holding period seen on chain, and the history
//                adds up to the wallet's real balance
//   unreconciled the start of the holding period was seen on chain, but the scanned
//                history does not yet add up to the wallet's balance (a transaction
//                may be missing); it is re-checked on later runs
//   inferred     the wallet was seen holding, but its start was not seen; firstHeld is
//                the earliest evidence, so the real time held is at least this long
//   observed     no on-chain history found; firstHeld is when this updater first saw the
//                wallet holding, so the real time held is at least this long
//   provisional  the history scan has not reached the present yet; the tier may change

const flowComplete = Boolean(state.flow.backfillDone && scanCaughtUpThisRun);

const flowProgress = state.flow.backfillDone
  ? 1
  : state.flow.scannedThrough
    ? Math.max(0, Math.min(1, (state.flow.scannedThrough - launchSeconds) / Math.max(1, state.flow.boundary - launchSeconds)))
    : 0;

const holders = holdersNow.map(([wallet, rawBalance]) => {
  const trading = state.wallets[wallet] || {};
  const record = state.holdingHistory[wallet] || {};

  let firstHeld = record.firstHeld || null;
  let status;

  if (!scanCaughtUpThisRun) {
    status = "provisional";
  } else if (record.verified && firstHeld) {
    status = "tracked";
  } else if (firstHeld && record.evidence === "inferred") {
    status = "inferred";
  } else if (firstHeld) {
    status = "unreconciled";
  } else {
    firstHeld = state.firstObserved[wallet] || null;
    status = "observed";
  }

  // Airdrop data: lifetime in/out across every transfer and swap.
  // flowOk means the ledger is complete AND adds up to the real balance.
  const flow = state.flowLedger[wallet] || null;
  const kind = state.ownerKind[wallet] || null;
  const toTokens = rawAmount => Number((rawAmount / (10 ** decimals)).toFixed(decimals));

  const flowOk = Boolean(
    flowComplete &&
    flow &&
    flow.inRaw - flow.outRaw === rawBalance
  );

  return {
    wallet,
    novicheckLabels: state.novicheckMetadata?.[wallet]?.labels || [],
    novicheckListed: Boolean(state.novicheckMetadata?.[wallet]?.listed),
    novicheckLive: Boolean(state.novicheckMetadata?.[wallet]?.live),
    novicheckListDate: state.novicheckMetadata?.[wallet]?.listDate || null,
    pumpFomoProfiles: {
      pump: state.pumpFomoMetadata?.[wallet]?.pump || [],
      fomo: state.pumpFomoMetadata?.[wallet]?.fomo || []
    },
    pumpFomoStatus: state.pumpFomoMetadata?.[wallet]?.status || null,
    isWallet: kind === "wallet" ? true : kind === "program" ? false : null,
    totalIn: flow ? toTokens(flow.inRaw) : null,
    totalOut: flow ? toTokens(flow.outRaw) : null,
    firstIn: flow?.firstIn || null,
    txCount: flow ? flow.txs : null,
    flowOk,
    firstBuy: trading.first || null,
    firstHeld,
    holdingStatus: status,
    historyScanned: scanCaughtUpThisRun,
    tier: getTier(firstHeld),
    tierProvisional: status === "provisional",
    tradeHistoryComplete: state.tradeHistoryScan?.done === true,
    profitMultiple: (
      state.tradeHistoryScan?.done === true &&
      Number(trading.pricedBuyTokens) > 0 &&
      Number(trading.buyTokens) > 0 &&
      Number(trading.pricedBuyTokens) >= Number(trading.buyTokens) * 0.8 &&
      Number(trading.buyCostUsd) > 0 &&
      Number.isFinite(priceUsd) &&
      priceUsd > trading.buyCostUsd / trading.pricedBuyTokens
    ) ? Number((priceUsd / (trading.buyCostUsd / trading.pricedBuyTokens)).toFixed(2)) : null,

    bought: Math.round(trading.bought || 0),
    sold: Math.round(trading.sold || 0),
    buyTokens: Number(trading.buyTokens) || 0,
    buyCostUsd: Number(trading.buyCostUsd) || 0,
    pricedBuyTokens: Number(trading.pricedBuyTokens) || 0,
    sellEvents: Array.isArray(trading.sellEvents) ? trading.sellEvents : [],

    balance: Number((rawBalance / (10 ** decimals)).toFixed(decimals)),

    buys: trading.buys || 0,
    sells: trading.sells || 0
  };
});

// ---- Community activity history ----
// Only compare complete on-chain snapshots. The first run seeds a baseline so
// existing holders are not incorrectly announced as newly joined.
const activityNow = new Date().toISOString();
const activityState = state.communityActivity;
// Version 4 aligns Community Activity milestones with the 1/4/7-day tier thresholds.
// Old tier events are rebuilt from the next complete holder snapshot so stale
// Diamond entries are removed and valid Plush/Diamond milestones are restored.
if (activityState.tierVersion !== 4) {
  for (const previous of Object.values(activityState.wallets || {})) {
    previous.plush = false;
    previous.diamond = false;
  }
  activityState.events = (activityState.events || []).filter(
    event => event.type !== "plush" && event.type !== "diamond"
  );
  activityState.tierVersion = 4;
}
const activityTierOrder = { Leaf: 0, Banana: 1, Plush: 2, Diamond: 3 };
const activityRanked = [...holders].sort((a, b) =>
  (activityTierOrder[b.tier] ?? -1) - (activityTierOrder[a.tier] ?? -1) ||
  (Date.parse(a.firstHeld || 0) || 0) - (Date.parse(b.firstHeld || 0) || 0) ||
  (Number(b.balance) || 0) - (Number(a.balance) || 0)
);
const activityRanks = new Map(activityRanked.map((holder, index) => [holder.wallet, index + 1]));
const activityHours = holder => holder.firstHeld && Number.isFinite(Date.parse(holder.firstHeld))
  ? Math.max(0, (Date.parse(activityNow) - Date.parse(holder.firstHeld)) / HOUR)
  : 0;
const addActivityEvent = (type, holder, rank) => {
  activityState.events.unshift({
    type,
    wallet: holder.wallet,
    at: activityNow,
    rank,
    tier: holder.tier || null,
    balance: Number(holder.balance) || 0,
    heldHours: Number(activityHours(holder).toFixed(2)),
    firstHeld: holder.firstHeld || null
  });
};
if (scanCaughtUpThisRun) {
  if (!activityState.initialized) {
    for (const holder of holders) {
      const rank = activityRanks.get(holder.wallet);
      const hours = activityHours(holder);
      activityState.wallets[holder.wallet] = {
        active: true,
        firstHeld: holder.firstHeld || null,
        plush: (holder.tier === "Plush" || holder.tier === "Diamond") && !holder.tierProvisional,
        diamond: holder.tier === "Diamond" && !holder.tierProvisional,
        sevenDay: hours >= 168,
        top100: rank <= 100,
        top20: rank <= 20
      };
    }
    activityState.initialized = true;
    activityState.baselineAt = activityNow;
    console.log("Community activity baseline created:", holders.length, "holders");
  } else {
    const currentWallets = new Set(holders.map(holder => holder.wallet));
    for (const holder of holders) {
      const rank = activityRanks.get(holder.wallet);
      const hours = activityHours(holder);
      let previous = activityState.wallets[holder.wallet];
      if (!previous) {
        previous = { active: false, firstHeld: null, diamond: false, sevenDay: false, top100: false, top20: false };
        activityState.wallets[holder.wallet] = previous;
        addActivityEvent("new_holder", holder, rank);
      } else if (previous.active === false) {
        addActivityEvent("returned", holder, rank);
      }

      if (previous.firstHeld !== (holder.firstHeld || null)) {
        previous.firstHeld = holder.firstHeld || null;
        previous.plush = false;
        previous.diamond = false;
        previous.sevenDay = false;
      }

      const isPlushOrAbove =
        (holder.tier === "Plush" || holder.tier === "Diamond") &&
        !holder.tierProvisional;

      // Reset milestone flags when a future tier-rule change means the wallet
      // no longer qualifies. If it qualifies again later, it can earn the tier anew.
      if (!isPlushOrAbove) previous.plush = false;
      if (holder.tier !== "Diamond" || holder.tierProvisional) previous.diamond = false;

      if (!previous.plush && isPlushOrAbove) {
        addActivityEvent("plush", holder, rank);
        previous.plush = true;
      }
      if (!previous.diamond && holder.tier === "Diamond" && !holder.tierProvisional) {
        addActivityEvent("diamond", holder, rank);
        previous.diamond = true;
      }
      if (!previous.sevenDay && hours >= 168 && !holder.tierProvisional) {
        addActivityEvent("seven_day", holder, rank);
        previous.sevenDay = true;
      }
      if (rank > 100) previous.top100 = false;
      else if (!previous.top100) {
        addActivityEvent("top_100", holder, rank);
        previous.top100 = true;
      }
      if (rank > 20) previous.top20 = false;
      else if (!previous.top20) {
        addActivityEvent("top_20", holder, rank);
        previous.top20 = true;
      }

      previous.active = true;
      previous.balance = Number(holder.balance) || 0;
      previous.rank = rank;
      previous.lastSeen = activityNow;
    }
    for (const [wallet, previous] of Object.entries(activityState.wallets)) {
      if (!currentWallets.has(wallet)) previous.active = false;
    }

    // A tier milestone is only displayed while the current complete snapshot
    // confirms that the wallet still qualifies for that tier.
    const currentHolderByWallet = new Map(holders.map(holder => [holder.wallet, holder]));
    activityState.events = activityState.events.filter(event => {
      if (event.type !== "plush" && event.type !== "diamond") return true;
      const holder = currentHolderByWallet.get(event.wallet);
      if (!holder || holder.tierProvisional) return false;
      if (event.type === "diamond") return holder.tier === "Diamond";
      return holder.tier === "Plush" || holder.tier === "Diamond";
    });
  }
  activityState.events = activityState.events.slice(0, 200);
}
const activityOutput = {
  meta: {
    updated: activityNow,
    initialized: Boolean(activityState.initialized),
    baselineAt: activityState.baselineAt || null,
    totalEvents: activityState.events.length
  },
  events: activityState.events
};

const tierCounts = {
  Leaf: 0,
  Plush: 0,
  Banana: 0,
  Diamond: 0
};

for (const holder of holders) {
  // Exclude confirmed program-owned addresses from public tier totals.
  // Keep unknown classifications (isWallet === null) until they are verified.
  if (holder.isWallet !== false && holder.tier && !holder.tierProvisional) {
    tierCounts[holder.tier]++;
  }
}

const statusCounts = { tracked: 0, unreconciled: 0, inferred: 0, observed: 0, provisional: 0 };

for (const holder of holders) {
  statusCounts[holder.holdingStatus]++;
}

const noTierHolders = holders.filter(holder => !holder.tier).length;

const nowMs = Date.now();
const scannedMs = scan.scannedThrough?.blockTime
  ? scan.scannedThrough.blockTime * 1000
  : null;

const scanProgress = scan.caughtUp && !scan.paginationToken
  ? 1
  : scannedMs
    ? Math.max(0, Math.min(1, (scannedMs - launchMs) / (nowMs - launchMs)))
    : 0;

const series = [...new Set([
  ...candles.keys(),
  ...Object.keys(state.hourly || {}).map(Number)
])]
  .sort((a, b) => a - b)
  .map(ms => {
    const candle = candles.get(ms);
    const volume = state.hourly[ms] || { buys: 0, sells: 0 };
    return {
      t: new Date(ms).toISOString().slice(0, 19) + "Z",
      buys: Math.round(volume.buys),
      sells: Math.round(volume.sells),
      o: candle ? Math.round(candle.o) : null,
      h: candle ? Math.round(candle.h) : null,
      l: candle ? Math.round(candle.l) : null,
      c: candle ? Math.round(candle.c) : null
    };
  });

fs.writeFileSync(
  OUT_FILE,
  JSON.stringify({
    meta: {
      sample: false,
      backfillDone: state.backfillDone,
      launch: LAUNCH,
      updated: new Date().toISOString().slice(0, 19) + "Z",

      intervalMinutes: Number(process.env.UPDATE_INTERVAL_MINUTES || 30),

      priceUsd,
      priceUpdated,
      priceSource,
      pricePool: state.pricePool || null,

      marketCapUsd: Number.isFinite(marketCapUsd)
        ? marketCapUsd
        : null,

      totalHolders: holders.length,
      trackedHolders: statusCounts.tracked,
      pendingHolders: statusCounts.provisional,
      noHistoryHolders: statusCounts.observed,
      inferredHolders: statusCounts.inferred,
      unreconciledHolders: statusCounts.unreconciled,
      noTierHolders,

      holdingScan: {
        complete: scanCaughtUpThisRun,
        progress: Number(scanProgress.toFixed(4)),
        scannedThrough: scannedMs
          ? new Date(scannedMs).toISOString().slice(0, 19) + "Z"
          : null,
        pages: scan.pagesProcessed,
        transactions: scan.transactionsProcessed,
        reconcile
      },

      flow: {
        complete: flowComplete,
        backfillDone: state.flow.backfillDone,
        progress: Number(flowProgress.toFixed(4)),
        pages: state.flow.pages,
        verifiedHolders: holders.filter(holder => holder.flowOk).length,
        programOwnedHolders: kindCounts.program
      },

      tierCounts,
      supply,
      decimals
    },

    holders,
    series
  })
);

fs.writeFileSync("activity.json", JSON.stringify(activityOutput));

save();

console.log(
  "Holders:", holders.length,
  "| tracked:", statusCounts.tracked,
  "| unreconciled:", statusCounts.unreconciled,
  "| inferred:", statusCounts.inferred,
  "| observed:", statusCounts.observed,
  "| provisional:", statusCounts.provisional,
  "| without tier:", noTierHolders,
  "| scan:", scanCaughtUpThisRun ? "complete" : `${Math.round(scanProgress * 100)}%`,
  "| tiers:", JSON.stringify(tierCounts),
  "| candles:", series.length
);
