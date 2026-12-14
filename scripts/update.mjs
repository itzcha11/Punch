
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
const EXCLUDE = new Set((process.env.EXCLUDE_WALLETS || "").split(",").filter(Boolean)); // pool / bonding curve owners
const launchMs = Date.parse(LAUNCH);
const HOUR = 3600000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Improved API handling: retries rate limits, server errors and network failures.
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
    const delay = retryAfter > 0
      ? retryAfter * 1000
      : Math.min(2000 * (2 ** i), 20000);

    console.warn(`API error ${status}, retry ${i + 1}/${tries} in ${delay}ms`);
    await sleep(delay);
  }

  throw new Error(
    `Gave up on ${url.replace(KEY, "***")}: ${lastError?.message || "Unknown error"}`
  );
}

const rpc = (method, params) => getJson(RPC, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
}).then(j => { if (j.error) throw new Error(JSON.stringify(j.error)); return j.result; });

// ---- state (incremental trade history, resumable) ----
// newestSig: newest swap already processed. oldestSig: how far the backfill has reached.
let state = { newestSig: null, oldestSig: null, backfillDone: false, wallets: {}, hourly: {} };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) }; } catch {}
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state));

// ---- 1. supply, for market cap ----
const sup = await rpc("getTokenSupply", [MINT]);
const supply = sup.value.uiAmount;
console.log("supply", supply);


// ---- 2. candles (GeckoTerminal, optional) ----
// Cached candles are retained if GeckoTerminal is unavailable.
const candles = new Map(
  Object.entries(state.candles || {}).map(([ts, candle]) => [
    Number(ts),
    candle
  ])
);

try {
  const pools = await getJson(
    `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${MINT}/pools`
  );

  const pool = pools.data?.[0]?.attributes?.address;

  if (!pool) {
    throw new Error("No pool found on GeckoTerminal");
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

  // Persist candles so future runs can survive API outages.
  state.candles = Object.fromEntries(candles);
  save();

  console.log("GeckoTerminal candles refreshed", candles.size, "pool", pool);

} catch (err) {
  console.warn("GeckoTerminal unavailable; continuing with holder analytics.");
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

// Walk back from before until stopSig, launch, or the end.
// Progress is saved after every page so interrupted runs can resume.
async function walk(before, stopSig, label) {
  let pages = 0, count = 0, newest = null, last = before, done = false;

  while (true) {
    const url = `${API}/addresses/${MINT}/transactions?api-key=${KEY}&type=SWAP&limit=100` + (last ? `&before=${last}` : "");
    const page = await getJson(url);

    if (!page.length) {
      done = true;
      break;
    }

    if (!newest) newest = page[0].signature;

    let hit = false;
    for (const tx of page) {
      if (tx.signature === stopSig || tx.timestamp * 1000 < launchMs - HOUR) {
        hit = true;
        break;
      }
      applyTx(tx);
      count++;
    }

    last = page[page.length - 1].signature;
    pages++;

    // Save the forward checkpoint after processing each page.
    if (label === "forward") {
      state.newestSig = page[0].signature;
      save();
    }

    // Save the historical backfill checkpoint after each page.
    if (label === "backfill") {
      state.oldestSig = last;
      save();
    }

    if (pages % 10 === 0) {
      console.log(label, "pages", pages, "swaps", count, "at", new Date(page[page.length - 1].timestamp * 1000).toISOString());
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

// 3a. Anything newer than the last run.
if (state.newestSig) {
  const r = await walk(null, state.newestSig, "forward");
  if (r.newest && r.done) state.newestSig = r.newest;
  save();
}

// 3b. Backfill older history until launch (may take several runs).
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
    balances[a.owner] = (balances[a.owner] || 0) + Number(a.amount) / 1e6;
  }

  await sleep(120);
}

const holdersNow = Object.entries(balances).filter(([w, b]) => b > 0 && !EXCLUDE.has(w));

// ---- 5. write holders.json ----
const holders = holdersNow
  .filter(([w]) => state.wallets[w]?.first)
  .map(([w, bal]) => {
    const s = state.wallets[w];
    return {
      wallet: w,
      firstBuy: s.first.slice(0, 19) + "Z",
      bought: Math.round(s.bought),
      sold: Math.round(s.sold),
      balance: Math.round(bal),
      buys: s.buys,
      sells: s.sells
    };
  });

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
    totalHolders: holdersNow.length,
    supply
  },
  holders,
  series
}));

console.log("holders", holders.length, "of", holdersNow.length, "candles", series.length);
