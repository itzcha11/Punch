
// Builds holders.json for the Punch site from live Solana data.
// Runs every 15 minutes in GitHub Actions. Needs HELIUS_API_KEY in the environment.
import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = "2026-12-11T09:29:00Z";
const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not set");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const API = `https://api.helius.xyz/v0`;
const STATE_FILE = "state.json";
const OUT_FILE = "holders.json";
const EXCLUDE = new Set((process.env.EXCLUDE_WALLETS || "").split(",").filter(Boolean));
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
      console.warn(`Network error, retry ${i + 1}/${tries}: ${err.message}`);
      await sleep(delay);
      continue;
    }
    if (res.ok) return res.json();
    const status = res.status;
    const body = (await res.text()).slice(0, 200);
    if (status !== 429 && status < 500) {
      throw new Error(`${status} ${url.replace(KEY, "***")}: ${body}`);
    }
    lastError = new Error(`HTTP ${status}: ${body}`);
    const retryAfter = Number(res.headers.get("retry-after"));
    const delay = retryAfter > 0 ? retryAfter * 1000 : Math.min(2000 * (2 ** i), 20000);
    console.warn(`API error ${status}, retry ${i + 1}/${tries} in ${delay}ms`);
    await sleep(delay);
  }
  throw new Error(`Gave up on ${url.replace(KEY, "***")}: ${lastError?.message || "Unknown error"}`);
}

const rpc = (method, params) => getJson(RPC, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
}).then(j => { if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; });

// ---- state (incremental trade history, resumable) ----
let state = { newestSig: null, oldestSig: null, backfillDone: false, wallets: {}, hourly: {} };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) }; } catch {}
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state));

// ---- 1. supply and actual mint decimals ----
const sup = await rpc("getTokenSupply", [MINT]);
const decimals = sup.value.decimals;
const supply = Number(sup.value.amount) / (10 ** decimals);
if (!Number.isFinite(supply) || supply <= 0) throw new Error("Could not read a valid token supply");
console.log("supply", supply, "decimals", decimals);

// ---- 2. candles (GeckoTerminal, optional) ----
// Candles are market-cap USD values (token price multiplied by total supply).
// Keep the last good price timestamp if GeckoTerminal is temporarily unavailable.
const candles = new Map(
  Object.entries(state.candles || {}).map(([ts, candle]) => [Number(ts), candle])
);

let freshSpotPriceUsd = null;
let freshPriceSource = null;

try {
  const pools = await getJson(
    `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${MINT}/pools`
  );
  const pool = pools.data?.[0]?.attributes?.address;
  if (!pool) throw new Error("No pool found on GeckoTerminal");

  // Read the pool's current USD mark price, making sure we select the PUNCH
  // side of the pair rather than accidentally using the quote token price.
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
    } else {
      console.warn("Could not identify PUNCH side of pool price; will use latest candle close.");
    }
  } catch (priceErr) {
    console.warn("Pool spot price unavailable; will use latest candle close:", priceErr.message);
  }

  await sleep(2100);
  const oh = await getJson(
    `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/hour?aggregate=1&limit=1000&currency=usd`
  );

  for (const [ts, o, h, l, c] of oh.data.attributes.ohlcv_list) {
    const ms = ts * 1000;
    if (ms < Math.floor(launchMs / HOUR) * HOUR) continue;
    candles.set(ms, { o: o * supply, h: h * supply, l: l * supply, c: c * supply });
  }

  state.candles = Object.fromEntries(candles);
  state.priceUpdated = new Date().toISOString();
  state.pricePool = pool;
  state.freshSpotPriceUsd = freshSpotPriceUsd;
  state.priceSource = freshPriceSource || "GeckoTerminal latest hourly candle close";
  save();
  console.log("GeckoTerminal candles refreshed", candles.size, "pool", pool);
} catch (err) {
  console.warn("GeckoTerminal unavailable; continuing with cached market data.");
  console.warn(err.message);
  console.log("Using cached candles:", candles.size);
}

// ---- 3. swaps: newest first, resumable ----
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
  const w = (state.wallets[trader] ||= { first: null, bought: 0, sold: 0, buys: 0, sells: 0 });
  const hr = (state.hourly[Math.floor(ms / HOUR) * HOUR] ||= { buys: 0, sells: 0 });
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
  let pages = 0, count = 0, newest = null, last = before, done = false;
  while (true) {
    const url = `${API}/addresses/${MINT}/transactions?api-key=${KEY}&type=SWAP&limit=100` + (last ? `&before=${last}` : "");
    const page = await getJson(url);
    if (!page.length) { done = true; break; }
    if (!newest) newest = page[0].signature;
    let hit = false;
    for (const tx of page) {
      if (tx.signature === stopSig || tx.timestamp * 1000 < launchMs - HOUR) { hit = true; break; }
      applyTx(tx);
      count++;
    }
    last = page[page.length - 1].signature;
    pages++;
    if (label === "forward") { state.newestSig = page[0].signature; save(); }
    if (label === "backfill") { state.oldestSig = last; save(); }
    if (pages % 10 === 0) {
      console.log(label, "pages", pages, "swaps", count, "at", new Date(page[page.length - 1].timestamp * 1000).toISOString());
    }
    if (hit) { done = true; break; }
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
  if (!state.newestSig && r.newest) state.newestSig = r.newest;
  state.oldestSig = r.last;
  state.backfillDone = r.done;
  save();
}
console.log("backfillDone", state.backfillDone);

// ---- 4. current balances ----
const balances = {};
for (let page = 1; ; page++) {
  const r = await rpc("getTokenAccounts", { mint: MINT, page, limit: 1000 });
  if (!r.token_accounts?.length) break;
  for (const a of r.token_accounts) {
    const amount = Number(a.amount) / (10 ** decimals);
    balances[a.owner] = (balances[a.owner] || 0) + amount;
  }
  await sleep(120);
}
const holdersNow = Object.entries(balances).filter(([w, b]) => b > 0 && !EXCLUDE.has(w));

// ---- 5. derive one shared USD token price from the latest market-cap candle ----
const latestCandle = [...candles.entries()].sort((a, b) => b[0] - a[0])[0];
const marketCapUsd = latestCandle?.[1]?.c;
const candlePriceUsd = Number.isFinite(marketCapUsd) && supply > 0 ? marketCapUsd / supply : null;
const priceUsd = Number.isFinite(state.freshSpotPriceUsd) && state.freshSpotPriceUsd > 0
  ? state.freshSpotPriceUsd
  : candlePriceUsd;
const priceSource = Number.isFinite(state.freshSpotPriceUsd) && state.freshSpotPriceUsd > 0
  ? (state.priceSource || "GeckoTerminal pool spot price")
  : "GeckoTerminal latest hourly candle close";
const priceUpdated = state.priceUpdated || null;
if (priceUsd !== null) console.log("PUNCH USD price", priceUsd, "source", priceSource, "updated", priceUpdated);
else console.warn("No valid PUNCH USD price available; frontend should show — rather than inventing a value.");

// ---- 6. write holders.json ----
// Include EVERY current positive-balance wallet.
// Wallets without a recorded first buy are marked untracked,
// rather than being excluded or incorrectly assigned to Leaf.

const holders = holdersNow.map(([w, bal]) => {
  const s = state.wallets[w];
  const hasTrackedFirstBuy = Boolean(s?.first);

  return {
    wallet: w,
    firstBuy: hasTrackedFirstBuy ? s.first : null,
    holdingStatus: hasTrackedFirstBuy ? "tracked" : "untracked",
    bought: Math.round(s?.bought || 0),
    sold: Math.round(s?.sold || 0),
    balance: Number(bal.toFixed(decimals)),
    buys: s?.buys || 0,
    sells: s?.sells || 0
  };
});

const trackedHolders = holders.filter(
  h => h.holdingStatus === "tracked"
).length;

const untrackedHolders = holders.length - trackedHolders;

const series = [...candles.keys()].sort((a, b) => a - b).map(ms => {
  const c = candles.get(ms), v = state.hourly[ms] || { buys: 0, sells: 0 };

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

fs.writeFileSync(OUT_FILE, JSON.stringify({
  meta: {
    sample: false,
    backfillDone: state.backfillDone,
    launch: LAUNCH,
    updated: new Date().toISOString().slice(0, 19) + "Z",
    priceUsd,
    priceUpdated,
    priceSource,
    pricePool: state.pricePool || null,
    marketCapUsd: Number.isFinite(marketCapUsd) ? marketCapUsd : null,

    // Every current positive-balance wallet is included.
    totalHolders: holders.length,
    trackedHolders,
    untrackedHolders,

    supply,
    decimals
  },
  holders,
  series
}));

console.log(
  "holders", holders.length,
  "total | tracked", trackedHolders,
  "| untracked", untrackedHolders,
  "| candles", series.length
);
