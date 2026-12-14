
// Builds holders.json for the Punch site from live Solana data.
// Existing swap tracking is preserved.
// Additional logic tracks holding time from inbound PUNCH transfers.
// Runs every 15 minutes in GitHub Actions.

import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = "2026-12-11T09:29:00Z";
const KEY = process.env.HELIUS_API_KEY;

if (!KEY) throw new Error("HELIUS_API_KEY is not set");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const API = "https://api.helius.xyz/v0";
const STATE_FILE = "state.json";
const OUT_FILE = "holders.json";
const EXCLUDE = new Set(
  (process.env.EXCLUDE_WALLETS || "").split(",").filter(Boolean)
);

const launchMs = Date.parse(LAUNCH);
const HOUR = 3600000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url, opts, tries = 6) {
  let lastError;

  for (let i = 0; i < tries; i++) {
    let res;

    try {
      res = await fetch(url, opts);
    } catch (err) {
      lastError = err;
      const delay = Math.min(2000 * (2 ** i), 20000);
      console.warn("Network retry:", err.message);
      await sleep(delay);
      continue;
    }

    if (res.ok) return res.json();

    const status = res.status;
    const body = (await res.text()).slice(0, 200);

    if (status !== 429 && status < 500) {
      throw new Error(`${status}: ${body}`);
    }

    lastError = new Error(`HTTP ${status}: ${body}`);

    const retryAfter = Number(res.headers.get("retry-after"));
    const delay = retryAfter > 0
      ? retryAfter * 1000
      : Math.min(2000 * (2 ** i), 20000);

    console.warn(`API error ${status}, retry ${i + 1}/${tries}`);
    await sleep(delay);
  }

  throw lastError || new Error("API request failed");
}

const rpc = (method, params) =>
  getJson(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params
    })
  }).then(j => {
    if (j.error) throw new Error(JSON.stringify(j.error));
    return j.result;
  });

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

// ---- 3. GeckoTerminal candles and price ----

const candles = new Map(
  Object.entries(state.candles || {}).map(
    ([ts, candle]) => [Number(ts), candle]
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
  state.priceSource = freshPriceSource || "GeckoTerminal latest hourly candle close";

  save();

  console.log("Candles refreshed", candles.size);

} catch (err) {
  console.warn("GeckoTerminal unavailable:", err.message);
}

// ---- 4. Existing swap tracking (preserved) ----

function applyTx(tx) {
  const trader = tx.feePayer;

  if (!trader || EXCLUDE.has(trader)) return;

  let net = 0;

  for (const t of tx.tokenTransfers || []) {
    if (t.mint !== MINT) continue;

    if (t.toUserAccount === trader) net += t.tokenAmount;
    if (t.fromUserAccount === trader) net -= t.tokenAmount;
  }

  if (!net) return;

  const ms = tx.timestamp * 1000;
  const iso = new Date(ms).toISOString();

  const w = (state.wallets[trader] ||= {
    first: null,
    bought: 0,
    sold: 0,
    buys: 0,
    sells: 0
  });

  const hr = (state.hourly[Math.floor(ms / HOUR) * HOUR] ||= {
    buys: 0,
    sells: 0
  });

  if (net > 0) {
    w.bought += net;
    w.buys++;
    hr.buys += net;

    if (!w.first || iso < w.first) w.first = iso;
  } else {
    w.sold += -net;
    w.sells++;
    hr.sells += -net;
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

    await sleep(120);
  }

  console.log(label, "finished", { pages, swaps: count, done });

  return { newest, last, done };
}

if (state.newestSig) {
  const r = await walk(null, state.newestSig, "forward");

  if (r.newest && r.done) state.newestSig = r.newest;

  save();
}

if (!state.backfillDone) {
  const r = await walk(state.oldestSig, null, "backfill");

  if (!state.newestSig && r.newest) {
    state.newestSig = r.newest;
  }

  state.oldestSig = r.last;
  state.backfillDone = r.done;

  save();
}

console.log("Swap backfill complete:", state.backfillDone);

// ---- 5. Current balances and token accounts ----

const balances = {};
const ownerAccounts = {};

for (let page = 1; ; page++) {
  const r = await rpc("getTokenAccounts", {
    mint: MINT,
    page,
    limit: 1000
  });

  if (!r.token_accounts?.length) break;

  for (const a of r.token_accounts) {
    const amount = Number(a.amount) / (10 ** decimals);

    balances[a.owner] = (balances[a.owner] || 0) + amount;

    (ownerAccounts[a.owner] ||= []).push(a.address);
  }

  await sleep(120);
}

const holdersNow = Object.entries(balances).filter(
  ([wallet, balance]) => balance > 0 && !EXCLUDE.has(wallet)
);

console.log("Current positive-balance holders:", holdersNow.length);

// ---- 6. Holding history scanner ----
// Scans signatures for each current token account.
// This is independent of swap history and includes transfer transactions.
// History is processed oldest-to-newest to determine the current holding session.

async function getAccountSignatures(address) {
  const signatures = [];
  let before = undefined;
  let reachedLaunch = false;

  while (true) {
    const config = { limit: 1000 };

    if (before) config.before = before;

    const page = await rpc("getSignaturesForAddress", [
      address,
      config
    ]);

    if (!page.length) break;

    for (const item of page) {
      if (item.err) continue;

      signatures.push({
        signature: item.signature,
        blockTime: item.blockTime
      });

      if (item.blockTime && item.blockTime * 1000 < launchMs) {
        reachedLaunch = true;
        break;
      }
    }

    if (reachedLaunch || page.length < 1000) break;

    before = page[page.length - 1].signature;

    await sleep(150);
  }

  return signatures.filter(
    item => item.blockTime && item.blockTime * 1000 >= launchMs
  );
}

async function getTransaction(signature) {
  return rpc("getTransaction", [
    signature,
    {
      encoding: "jsonParsed",
      commitment: "confirmed",
      maxSupportedTransactionVersion: 1
    }
  ]);
}

async function scanWalletHistory(wallet, tokenAccounts) {
  const allSignatures = new Map();

  for (const account of tokenAccounts) {
    const signatures = await getAccountSignatures(account);

    for (const item of signatures) {
      allSignatures.set(item.signature, item.blockTime);
    }

    await sleep(120);
  }

  const ordered = [...allSignatures.entries()]
    .sort((a, b) => a[1] - b[1]);

  let balance = 0;
  let firstHeld = null;
  let transactionsRead = 0;
  let errors = 0;

  for (const [signature, blockTime] of ordered) {
    try {
      const tx = await getTransaction(signature);

      if (!tx || tx.meta?.err) continue;

      let pre = 0;
      let post = 0;

      for (const entry of tx.meta?.preTokenBalances || []) {
        if (
          entry.mint === MINT &&
          entry.owner === wallet
        ) {
          pre += Number(entry.uiTokenAmount?.amount || 0);
        }
      }

      for (const entry of tx.meta?.postTokenBalances || []) {
        if (
          entry.mint === MINT &&
          entry.owner === wallet
        ) {
          post += Number(entry.uiTokenAmount?.amount || 0);
        }
      }

      // Convert raw token amounts to display units.
      pre /= 10 ** decimals;
      post /= 10 ** decimals;

      // Ignore transactions that do not change this wallet's balance.
      if (pre === post) continue;

      if (pre <= 0 && post > 0) {
        firstHeld = new Date(blockTime * 1000).toISOString();
      }

      if (post <= 0) {
        firstHeld = null;
      }

      balance = post;
      transactionsRead++;

    } catch (err) {
      errors++;
      console.warn(
        "Holding history transaction error",
        wallet,
        signature,
        err.message
      );
    }

    if (transactionsRead % 20 === 0 && transactionsRead > 0) {
      await sleep(150);
    }
  }

  return {
    firstHeld,
    transactionsRead,
    errors,
    scannedSignatures: ordered.length
  };
}

// Only scan wallets without a saved history record.
// This avoids rescanning every wallet on every 15-minute update.
// The batch limit prevents overwhelming Helius Free.
const HISTORY_BATCH = 1700;

const walletsToScan = holdersNow
  .filter(([wallet]) => !state.holdingHistory[wallet]?.scanned)
  .slice(0, HISTORY_BATCH);

console.log(
  "Holding-history scan batch:",
  walletsToScan.length,
  "of",
  holdersNow.length
);

for (const [wallet] of walletsToScan) {
  const accounts = ownerAccounts[wallet] || [];

  try {
    console.log("Scanning holder:", wallet);

    const result = await scanWalletHistory(wallet, accounts);

    state.holdingHistory[wallet] = {
      firstHeld: result.firstHeld,
      scanned: true,
      scannedAt: new Date().toISOString(),
      scannedSignatures: result.scannedSignatures,
      transactionsRead: result.transactionsRead,
      errors: result.errors
    };

    save();

    console.log(
      "Holder history complete:",
      wallet,
      result.firstHeld,
      "signatures:",
      result.scannedSignatures,
      "errors:",
      result.errors
    );

  } catch (err) {
    console.warn("Could not scan wallet:", wallet, err.message);

    state.holdingHistory[wallet] = {
      ...state.holdingHistory[wallet],
      scanned: false,
      lastError: err.message
    };

    save();
  }
}

// ---- 7. Derive market price ----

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

  const hours = (Date.now() - Date.parse(firstHeld)) / HOUR;

  if (hours < 6) return "Leaf";
  if (hours < 24) return "Branch";
  if (hours < 48) return "Plush";
  if (hours < 72) return "Banana";

  return "Apple";
}

// ---- 9. Write holders.json ----

const holders = holdersNow.map(([wallet, balance]) => {
  const trading = state.wallets[wallet] || {};
  const history = state.holdingHistory[wallet] || {};

  const firstHeld = history.firstHeld || null;
  const tier = getTier(firstHeld);

  return {
    wallet,

    // Preserve original purchase history.
    firstBuy: trading.first || null,

    // New independent holding history.
    firstHeld,

    holdingStatus: firstHeld
      ? (history.errors > 0 ? "estimated" : "tracked")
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
  holder => holder.firstHeld
).length;

const pendingHolders = holders.length - trackedHolders;

const series = [...candles.keys()]
  .sort((a, b) => a - b)
  .map(ms => {
    const c = candles.get(ms);
    const v = state.hourly[ms] || { buys: 0, sells: 0 };

    return {
      t: new Date(ms).toISOString().slice(0, 19) + "Z",
      buys: Math.round(v.buys),
      sells: Math.round(v.sells),
      o: Math.round(c.o),
      h: Math.round(c.h),
      l: Math.round(c.l),
      c: Math.round(c.c)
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
  "| tiers:", JSON.stringify(tierCounts),
  "| candles:", series.length
);
