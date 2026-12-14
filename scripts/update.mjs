
import fs from "node:fs";

// Punch holder and market-data updater.
// Tracks when each current holder first received PUNCH.
// Purchases and transfers both count. The recipient gets their own timer.

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = "2026-12-11T09:29:00Z";
const KEY = process.env.HELIUS_API_KEY;

if (!KEY) throw new Error("HELIUS_API_KEY is not set");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const API = "https://api.helius.xyz/v0";
const STATE_FILE = "state.json";
const OUT_FILE = "holders.json";

// Version 3 replaces the old per-token-account history scanner.
const SCANNER_VERSION = 3;

const EXCLUDE = new Set(
  (process.env.EXCLUDE_WALLETS || "").split(",").filter(Boolean)
);

const launchMs = Date.parse(LAUNCH);
const launchSeconds = Math.floor(launchMs / 1000);
const HOUR = 3600000;

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

// Stay below the Helius Free plan's 10 requests/second limit.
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

// ---- 6. Holding history using Helius filtered wallet history ----

// Instead of retrieving every signature from each token account,
// ask Helius for transactions that changed the wallet's token accounts.
//
// This includes incoming and outgoing token-account activity.
// The mint is checked locally so unrelated token movements are ignored.

function getTokenBalanceForWallet(entries, wallet) {
  let total = 0;

  for (const entry of entries || []) {
    if (entry.mint !== MINT) continue;

    // Helius supplies the token-account owner in token balance metadata.
    if (entry.owner !== wallet) continue;

    const amount = Number(entry.uiTokenAmount?.amount || 0);
    total += amount / (10 ** decimals);
  }

  return total;
}

function extractHistoryPage(response) {
  if (Array.isArray(response)) {
    return {
      data: response,
      paginationToken: null
    };
  }

  return {
    data: response?.data || response?.result?.data || [],
    paginationToken:
      response?.paginationToken ||
      response?.result?.paginationToken ||
      null
  };
}

async function getWalletHistoryPage(wallet, paginationToken) {
  const config = {
    transactionDetails: "full",
    sortOrder: "asc",
    limit: 1000,
    filters: {
      tokenAccounts: "balanceChanged",
      blockTime: {
        gte: launchSeconds
      },
      status: "succeeded"
    }
  };

  if (paginationToken) {
    config.paginationToken = paginationToken;
  }

  return rpc("getTransactionsForAddress", [
    wallet,
    config
  ]);
}

async function scanWalletHistory(wallet) {
  let paginationToken = null;
  let firstHeld = null;
  let previousBalance = 0;

  let pages = 0;
  let transactionsRead = 0;
  let matchingTransactions = 0;

  while (true) {
    console.log(
      "Fetching filtered history:",
      wallet,
      "page",
      pages + 1
    );

    const response = await getWalletHistoryPage(
      wallet,
      paginationToken
    );

    const page = extractHistoryPage(response);

    if (!page.data.length && !page.paginationToken) {
      break;
    }

    // The API returns chronological order when sortOrder is asc.
    for (const tx of page.data) {
      const meta = tx.meta;

      if (!meta || meta.err) continue;

      const blockTime =
        tx.blockTime ||
        tx.block_time ||
        tx.timestamp ||
        null;

      if (!blockTime) continue;

      if (blockTime * 1000 < launchMs) continue;

      const before = getTokenBalanceForWallet(
        meta.preTokenBalances,
        wallet
      );

      const after = getTokenBalanceForWallet(
        meta.postTokenBalances,
        wallet
      );

      transactionsRead++;

      if (Math.abs(after - before) < 0.0000001) {
        continue;
      }

      matchingTransactions++;

      // Start the timer when the wallet moves from zero to positive.
      if (before <= 0 && after > 0) {
        firstHeld = new Date(blockTime * 1000).toISOString();
      }

      // A complete exit resets the timer.
      if (before > 0 && after <= 0) {
        firstHeld = null;
      }

      previousBalance = after;
    }

    pages++;

    console.log(
      "Filtered history progress:",
      wallet,
      "pages:",
      pages,
      "transactions:",
      transactionsRead,
      "PUNCH balance changes:",
      matchingTransactions
    );

    paginationToken = page.paginationToken;

    if (!paginationToken) break;
  }

  // A wallet that currently holds PUNCH but has no discoverable
  // history must remain unverified rather than receiving a false tier.
  return {
    firstHeld,
    pages,
    transactionsRead,
    matchingTransactions,
    complete: true
  };
}

// Process every current positive-balance wallet.
// Existing v2 histories are rescanned using the new method.

const walletsToScan = holdersNow.filter(([wallet]) => {
  const history = state.holdingHistory[wallet];

  return !history?.scanned ||
    history.scannerVersion !== SCANNER_VERSION;
});

console.log(
  "Holding-history queue:",
  walletsToScan.length,
  "wallets out of",
  holdersNow.length
);

let completedThisRun = 0;
let failedThisRun = 0;

for (let i = 0; i < walletsToScan.length; i++) {
  const [wallet] = walletsToScan[i];

  console.log(
    `Scanning wallet ${i + 1}/${walletsToScan.length}:`,
    wallet
  );

  try {
    const result = await scanWalletHistory(wallet);

    state.holdingHistory[wallet] = {
      firstHeld: result.firstHeld,
      scanned: result.complete,
      scannerVersion: SCANNER_VERSION,
      scannedAt: new Date().toISOString(),
      pages: result.pages,
      transactionsRead: result.transactionsRead,
      matchingTransactions: result.matchingTransactions
    };

    save();

    completedThisRun++;

    console.log(
      "Wallet history result:",
      wallet,
      "firstHeld:",
      result.firstHeld,
      "pages:",
      result.pages,
      "transactions:",
      result.transactionsRead,
      "PUNCH changes:",
      result.matchingTransactions,
      "complete:",
      result.complete
    );

  } catch (err) {
    failedThisRun++;

    state.holdingHistory[wallet] = {
      ...state.holdingHistory[wallet],
      scanned: false,
      scannerVersion: SCANNER_VERSION,
      lastError: err.message,
      lastAttempt: new Date().toISOString()
    };

    save();

    console.warn(
      "Wallet scan failed:",
      wallet,
      err.message
    );
  }
}

console.log(
  "Holding-history run finished:",
  "completed", completedThisRun,
  "| failed", failedThisRun,
  "| remaining",
  holdersNow.filter(([wallet]) => {
    const history = state.holdingHistory[wallet];

    return !history?.scanned ||
      history.scannerVersion !== SCANNER_VERSION;
  }).length
);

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
