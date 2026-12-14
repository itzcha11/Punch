
import fs from "node:fs";

// Punch holder and market-data updater.
// Tracks holding time for every current positive-balance PUNCH wallet.
// Purchases and transfers count. A wallet's timer resets only when
// its total PUNCH balance reaches zero.

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = "2026-12-11T09:29:00Z";
const KEY = process.env.HELIUS_API_KEY;

if (!KEY) throw new Error("HELIUS_API_KEY is not set");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const API = "https://api.helius.xyz/v0";
const STATE_FILE = "state.json";
const OUT_FILE = "holders.json";

const SCANNER_VERSION = 5;

const EXCLUDE = new Set(
  (process.env.EXCLUDE_WALLETS || "")
    .split(",")
    .map(x => x.trim())
    .filter(Boolean)
);

const launchMs = Date.parse(LAUNCH);
const launchSeconds = Math.floor(launchMs / 1000);
const HOUR = 3600000;

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

// ---- Request pacing ----

let nextRequestAt = 0;
const REQUEST_INTERVAL_MS = 350;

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
        signal: AbortSignal.timeout(30000)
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

const save = () => {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
};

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

// ---- 4. Existing swap tracking ----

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

// ---- 5. Current balances ----

const balances = {};

for (let page = 1; ; page++) {
  const result = await rpc("getTokenAccounts", {
    mint: MINT,
    page,
    limit: 1000
  });

  if (!result.token_accounts?.length) break;

  for (const account of result.token_accounts) {
    const amount = Number(account.amount) / (10 ** decimals);

    balances[account.owner] =
      (balances[account.owner] || 0) + amount;
  }
}

const holdersNow = Object.entries(balances).filter(
  ([wallet, balance]) => balance > 0 && !EXCLUDE.has(wallet)
);

console.log("Current positive-balance holders:", holdersNow.length);

// ---- 6. Global PUNCH holding history ----

// IMPORTANT:
// This section uses the Helius Parsed Events Scan API.
// Its global mint-address query must be validated against the live API
// before its results are treated as complete.

if (state.holdingScannerVersion !== SCANNER_VERSION) {
  state.legacyHoldingHistory = state.holdingHistory || {};
  state.holdingHistory = {};

  state.punchHoldingScan = {
    paginationToken: null,
    complete: false,
    transactionsProcessed: 0,
    pagesProcessed: 0,
    seenSignatures: []
  };

  state.holdingScannerVersion = SCANNER_VERSION;
  save();

  console.log("Initialised global PUNCH holding scan");
}

state.holdingHistory ||= {};

state.punchHoldingScan ||= {
  paginationToken: null,
  complete: false,
  transactionsProcessed: 0,
  pagesProcessed: 0,
  seenSignatures: []
};

const holdingScan = state.punchHoldingScan;

const MAX_GLOBAL_SCAN_PAGES_PER_RUN = 50;

function getOwnerBalances(entries) {
  const result = {};

  for (const entry of entries || []) {
    if (entry.mint !== MINT || !entry.owner) continue;

    const rawAmount = Number(entry.uiTokenAmount?.amount || 0);
    const amount = rawAmount / (10 ** decimals);

    result[entry.owner] = (result[entry.owner] || 0) + amount;
  }

  return result;
}

async function getGlobalPunchHistoryPage(paginationToken) {
  const url =
    `https://mainnet.helius-rpc.com/v1/parsed-events/scan?api-key=${KEY}`;

  const body = {
    address: MINT,

    match: {
      mints: [
        { mint: MINT }
      ]
    },

    tokenAccounts: "balanceChanged",

    time: {
      gte: launchSeconds
    },

    sortOrder: "asc",
    status: "succeeded",
    returnShape: "transactions",
    rawTransaction: "json",

    limit: 100,

    budget: {
      maxScannedTransactions: 10000
    }
  };

  if (paginationToken) {
    body.paginationToken = paginationToken;
  }

  return getJson(url, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

function processGlobalPunchTransaction(tx) {
  const blockTime = tx.parsed?.blockTime;

  if (!blockTime) {
    throw new Error(
      `Missing blockTime for transaction ${tx.signature}`
    );
  }

  const meta = tx.rawTransaction?.meta;

  if (!meta) {
    throw new Error(
      `Missing transaction metadata for ${tx.signature}`
    );
  }

  if (meta.err) return;

  const beforeBalances = getOwnerBalances(meta.preTokenBalances);
  const afterBalances = getOwnerBalances(meta.postTokenBalances);

  const owners = new Set([
    ...Object.keys(beforeBalances),
    ...Object.keys(afterBalances)
  ]);

  const transactionTime = new Date(blockTime * 1000).toISOString();

  for (const wallet of owners) {
    if (EXCLUDE.has(wallet)) continue;

    const before = beforeBalances[wallet] || 0;
    const after = afterBalances[wallet] || 0;

    if (Math.abs(after - before) < 0.0000001) continue;

    const history = state.holdingHistory[wallet] ||= {
      firstHeld: null,
      scanned: false,
      scannerVersion: SCANNER_VERSION
    };

    if (before <= 0 && after > 0) {
      history.firstHeld = transactionTime;
    }

    if (before > 0 && after <= 0) {
      history.firstHeld = null;
    }
  }
}

let pagesThisRun = 0;

while (
  !holdingScan.complete &&
  pagesThisRun < MAX_GLOBAL_SCAN_PAGES_PER_RUN
) {
  console.log(
    "Fetching global PUNCH activity page",
    holdingScan.pagesProcessed + 1
  );

  const response = await getGlobalPunchHistoryPage(
    holdingScan.paginationToken
  );

  if (response.error) {
    throw new Error(JSON.stringify(response.error));
  }

  const transactions = response.data || [];

  if (!Array.isArray(transactions)) {
    throw new Error("Helius returned an unexpected scan data format");
  }

  // Detect repeated pages before applying them twice.
  const signatures = transactions
    .map(tx => tx.signature)
    .filter(Boolean);

  const seen = new Set(holdingScan.seenSignatures || []);
  const newSignatures = signatures.filter(sig => !seen.has(sig));

  if (transactions.length > 0 && newSignatures.length === 0) {
    throw new Error(
      "Global scan returned no new signatures. Stopping to prevent repeated pagination."
    );
  }

  for (const tx of transactions) {
    if (!tx.signature || seen.has(tx.signature)) continue;

    processGlobalPunchTransaction(tx);
    seen.add(tx.signature);
    holdingScan.transactionsProcessed++;
  }

  holdingScan.seenSignatures = [...seen];

  pagesThisRun++;
  holdingScan.pagesProcessed++;

  const nextToken = response.paginationToken || null;
  const stoppedOn = response.scan?.stoppedOn;

  console.log(
    "Global PUNCH scan:",
    "page", holdingScan.pagesProcessed,
    "| returned", transactions.length,
    "| new signatures", newSignatures.length,
    "| total processed", holdingScan.transactionsProcessed,
    "| scanned", response.scan?.scannedTransactions,
    "| credits", response.scan?.creditsCharged,
    "| stopped on", stoppedOn
  );

  if (!nextToken && stoppedOn !== "windowEnd") {
    throw new Error(
      `Scan ended without a continuation token. stoppedOn=${stoppedOn}`
    );
  }

  holdingScan.paginationToken = nextToken;

  if (!nextToken && stoppedOn === "windowEnd") {
    holdingScan.complete = true;
  }

  save();
}

if (holdingScan.complete) {
  for (const [wallet] of holdersNow) {
    const history = state.holdingHistory[wallet] ||= {
      firstHeld: null
    };

    history.scanned = true;
    history.scannerVersion = SCANNER_VERSION;
    history.scannedAt = new Date().toISOString();
  }

  save();

  console.log(
    "Global PUNCH history scan complete:",
    holdingScan.transactionsProcessed,
    "transactions across",
    holdingScan.pagesProcessed,
    "pages"
  );
} else {
  console.log(
    "Global PUNCH history scan paused safely.",
    "It will resume on the next workflow run."
  );
}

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

  if (hours < 6) return "Leaf";
  if (hours < 24) return "Branch";
  if (hours < 48) return "Plush";
  if (hours < 72) return "Banana";

  return "Apple";
}

// ---- 9. Build complete current holder list ----

const holders = holdersNow.map(([wallet, balance]) => {
  const trading = state.wallets[wallet] || {};
  const history = state.holdingHistory[wallet] || {};

  const firstHeld = history.firstHeld || null;
  const tier = getTier(firstHeld);

  return {
    wallet,
    firstBuy: trading.first || null,
    firstHeld,

    holdingStatus: history.scanned && firstHeld
      ? "tracked"
      : history.scanned
        ? "no-history-found"
        : "pending",

    historyScanned: Boolean(history.scanned),
    tier,

    bought: Math.round(trading.bought || 0),
    sold: Math.round(trading.sold || 0),

    balance: Number(balance.toFixed(decimals)),

    buys: trading.buys || 0,
    sells: trading.sells || 0
  };
});

const tierCounts = {
  Leaf: 0,
  Branch: 0,
  Plush: 0,
  Banana: 0,
  Apple: 0
};

for (const holder of holders) {
  if (holder.tier) tierCounts[holder.tier]++;
}

const trackedHolders = holders.filter(
  holder => holder.holdingStatus === "tracked"
).length;

const pendingHolders = holders.filter(
  holder => holder.holdingStatus === "pending"
).length;

const noHistoryHolders = holders.filter(
  holder => holder.holdingStatus === "no-history-found"
).length;

const series = [...candles.keys()]
  .sort((a, b) => a - b)
  .map(ms => {
    const candle = candles.get(ms);
    const volume = state.hourly[ms] || {
      buys: 0,
      sells: 0
    };

    return {
      t: new Date(ms).toISOString().slice(0, 19) + "Z",
      buys: Math.round(volume.buys),
      sells: Math.round(volume.sells),
      o: Math.round(candle.o),
      h: Math.round(candle.h),
      l: Math.round(candle.l),
      c: Math.round(candle.c)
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

      priceUsd,
      priceUpdated,
      priceSource,
      pricePool: state.pricePool || null,

      marketCapUsd: Number.isFinite(marketCapUsd)
        ? marketCapUsd
        : null,

      totalHolders: holders.length,
      trackedHolders,
      pendingHolders,
      noHistoryHolders,

      tierCounts,
      supply,
      decimals
    },

    holders,
    series
  })
);

console.log(
  "Holders:", holders.length,
  "| tracked:", trackedHolders,
  "| pending:", pendingHolders,
  "| no history:", noHistoryHolders,
  "| tiers:", JSON.stringify(tierCounts),
  "| candles:", series.length
);
