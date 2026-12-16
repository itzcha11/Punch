import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = "2026-12-11T09:29:00Z";
const LAUNCH_SECONDS = Math.floor(Date.parse(LAUNCH) / 1000);
const KEY = process.env.HELIUS_API_KEY;
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const SCAN_URL = `https://mainnet.helius-rpc.com/v1/parsed-events/scan?api-key=${KEY}`;
const OUTPUT = "trade-attribution.json";
const BUDGET_MS = Number(process.env.TRADE_SCAN_BUDGET_MINUTES || 20) * 60000;
const startedAt = Date.now();
const timeLeft = () => BUDGET_MS - (Date.now() - startedAt);
const EXCLUDE = new Set([
  "FnMRwJWA9N4j4GjdXhvt2DHuS6XC4aCpfubrWbmSHmVT"
]);
const HOUR = 3600000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let nextRequestAt = 0;

if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

async function getJson(url, options = {}, retries = 6) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt++) {
    const wait = Math.max(0, nextRequestAt - Date.now());
    nextRequestAt = Math.max(Date.now(), nextRequestAt) + 350;
    if (wait) await sleep(wait);
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(60000)
      });
      if (response.ok) return await response.json();
      const body = (await response.text()).slice(0, 300);
      lastError = new Error(`HTTP ${response.status}: ${body}`);
      if (response.status !== 429 && response.status < 500) throw lastError;
    } catch (error) {
      lastError = error;
    }
    if (attempt < retries - 1) await sleep(Math.min(2000 * (2 ** attempt), 30000));
  }
  throw lastError || new Error("Helius request failed");
}

const rpc = async (method, params) => {
  const result = await getJson(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  if (result.error) throw new Error(JSON.stringify(result.error));
  return result.result;
};

let output;
try {
  output = JSON.parse(fs.readFileSync(OUTPUT, "utf8"));
  if (output.version !== 1 || output.mint !== MINT) throw new Error("Trade attribution file version or mint mismatch");
} catch {
  output = {
    version: 1,
    mint: MINT,
    launch: LAUNCH,
    createdAt: new Date().toISOString(),
    scan: {
      paginationToken: null,
      done: false,
      pages: 0,
      transactions: 0,
      swapTransactions: 0,
      attributedTransactions: 0,
      unresolvedTransactions: 0,
      nonSwapTransactions: 0,
      recent: [],
      unresolved: []
    },
    wallets: {},
    hourly: {}
  };
}
output.scan.recent ||= [];
output.scan.unresolved ||= [];
output.wallets ||= {};
output.hourly ||= {};

const supplyInfo = await rpc("getTokenSupply", [MINT]);
const decimals = supplyInfo.value.decimals;
const divisor = 10 ** decimals;
const supply = Number(supplyInfo.value.amount) / divisor;
if (!Number.isFinite(supply) || supply <= 0) throw new Error("Invalid PUNCH supply");

let candles = {};
try {
  const state = JSON.parse(fs.readFileSync("state.json", "utf8"));
  candles = state.candles || {};
} catch {}

function getRawOwnerBalances(entries) {
  const balances = {};
  for (const entry of entries || []) {
    if (entry.mint !== MINT || !entry.owner) continue;
    const amount = Number(entry.uiTokenAmount?.amount || 0);
    if (!Number.isSafeInteger(amount)) throw new Error("PUNCH raw token amount exceeds safe integer range");
    balances[entry.owner] = (balances[entry.owner] || 0) + amount;
  }
  return balances;
}

function transactionMessage(tx) {
  const raw = tx.rawTransaction || {};
  return raw.transaction?.message || raw.message || {};
}

function signerAddresses(tx) {
  const message = transactionMessage(tx);
  const keys = message.accountKeys || [];
  const required = Number(message.header?.numRequiredSignatures);
  if (!Number.isInteger(required) || required < 1 || required > keys.length) return null;
  return new Set(keys.slice(0, required).map(key =>
    typeof key === "string" ? key : key?.pubkey || key?.toString?.()
  ).filter(Boolean));
}

function instructionLogs(tx) {
  return tx.rawTransaction?.meta?.logMessages ||
    tx.logMessages ||
    tx.events?.map(event => event?.description || "").filter(Boolean) ||
    [];
}

function isSwapTransaction(tx) {
  // Do not count token transfers, holder distributions, LP movements, or burns.
  // A successful decoded program instruction must explicitly identify a swap/buy/sell.
  return instructionLogs(tx).some(line =>
    /Program log: Instruction:\s*(?:[A-Za-z0-9_]*Swap[A-Za-z0-9_]*|Buy[A-Za-z0-9_]*|Sell[A-Za-z0-9_]*)\b/i.test(line)
  );
}

function blockTime(tx) {
  const value = tx.parsed?.blockTime ?? tx.blockTime ?? tx.rawTransaction?.blockTime;
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    throw new Error(`Missing block time for ${tx.signature || "unknown transaction"}`);
  }
  return timestamp;
}

function candlePrice(ms) {
  const candle = candles[String(Math.floor(ms / HOUR) * HOUR)];
  const cap = Number(candle?.c);
  return Number.isFinite(cap) && cap > 0 ? cap / supply : null;
}

function addUnresolved(tx, reason, changedOwners, signerSet, logs) {
  output.scan.unresolvedTransactions++;
  if (output.scan.unresolved.length < 100) {
    output.scan.unresolved.push({
      signature: tx.signature || null,
      reason,
      changedOwners,
      signers: signerSet ? [...signerSet].slice(0, 12) : null,
      instructions: logs.filter(line => /Instruction:/i.test(line)).slice(0, 12)
    });
  }
}

function applySwap(tx) {
  const meta = tx.rawTransaction?.meta;
  if (!meta) {
    addUnresolved(tx, "missing-transaction-metadata", [], null, []);
    return;
  }
  if (meta.err) return;

  const before = getRawOwnerBalances(meta.preTokenBalances);
  const after = getRawOwnerBalances(meta.postTokenBalances);
  const changedOwners = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .map(wallet => ({ wallet, delta: (after[wallet] || 0) - (before[wallet] || 0) }))
    .filter(item => item.delta !== 0 && !EXCLUDE.has(item.wallet));

  const signers = signerAddresses(tx);
  if (!signers) {
    addUnresolved(tx, "signer-metadata-unavailable", changedOwners.map(x => x.wallet), null, instructionLogs(tx));
    return;
  }

  // A trader must both own the changed PUNCH balance and have signed the
  // transaction. Fee payer alone is deliberately not used: relayers can pay fees.
  const traderChanges = changedOwners.filter(item => signers.has(item.wallet));
  if (traderChanges.length !== 1) {
    addUnresolved(
      tx,
      traderChanges.length ? "multiple-signer-owners-changed" : "no-signer-owner-balance-change",
      changedOwners.map(x => x.wallet),
      signers,
      instructionLogs(tx)
    );
    return;
  }

  const { wallet, delta } = traderChanges[0];
  const seconds = blockTime(tx);
  const ms = seconds * 1000;
  const at = new Date(ms).toISOString();
  const tokensRaw = Math.abs(delta);
  const tokens = tokensRaw / divisor;
  const price = candlePrice(ms);
  const record = output.wallets[wallet] ||= {
    boughtRaw: 0,
    soldRaw: 0,
    buys: 0,
    sells: 0,
    firstBuy: null,
    buyCostUsd: 0,
    pricedBuyRaw: 0,
    sellEvents: []
  };
  const hour = output.hourly[String(Math.floor(ms / HOUR) * HOUR)] ||= {
    boughtRaw: 0,
    soldRaw: 0,
    buys: 0,
    sells: 0
  };

  if (delta > 0) {
    record.boughtRaw += tokensRaw;
    record.buys++;
    record.firstBuy = !record.firstBuy || at < record.firstBuy ? at : record.firstBuy;
    hour.boughtRaw += tokensRaw;
    hour.buys++;
    if (price !== null) {
      record.buyCostUsd += tokens * price;
      record.pricedBuyRaw += tokensRaw;
    }
  } else {
    record.soldRaw += tokensRaw;
    record.sells++;
    hour.soldRaw += tokensRaw;
    hour.sells++;
    record.sellEvents.push({
      at,
      tokensRaw,
      unitPriceUsd: price,
      valueUsd: price === null ? null : tokens * price,
      signature: tx.signature
    });
    record.sellEvents.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    record.sellEvents = record.sellEvents.slice(0, 20);
  }
  output.scan.attributedTransactions++;
}

function save() {
  output.updatedAt = new Date().toISOString();
  fs.writeFileSync(OUTPUT, JSON.stringify(output));
}

while (!output.scan.done && timeLeft() > 60000) {
  const body = {
    address: MINT,
    match: { mints: [{ mint: MINT }] },
    tokenAccounts: "balanceChanged",
    sortOrder: "asc",
    status: "succeeded",
    commitment: "finalized",
    returnShape: "transactions",
    rawTransaction: "json",
    time: { gte: LAUNCH_SECONDS },
    limit: 100,
    budget: { maxScannedTransactions: 10000 }
  };
  if (output.scan.paginationToken) body.paginationToken = output.scan.paginationToken;

  const response = await getJson(SCAN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (response.error) throw new Error(JSON.stringify(response.error));
  if (!Array.isArray(response.data)) throw new Error("Unexpected Helius scan response");

  const recent = new Set(output.scan.recent);
  let applied = 0;
  for (const tx of response.data) {
    if (!tx.signature || recent.has(tx.signature)) continue;
    if (tx.rawTransaction?.meta?.err) continue;

    if (isSwapTransaction(tx)) {
      output.scan.swapTransactions++;
      applySwap(tx);
    } else {
      output.scan.nonSwapTransactions++;
    }

    recent.add(tx.signature);
    output.scan.recent.push(tx.signature);
    applied++;
  }
  output.scan.recent = output.scan.recent.slice(-3000);
  output.scan.transactions += applied;
  output.scan.pages++;

  const nextToken = response.paginationToken || null;
  const stoppedOn = response.scan?.stoppedOn;
  console.log(
    "Trade attribution page", output.scan.pages,
    "| returned", response.data.length,
    "| applied", applied,
    "| swaps", output.scan.swapTransactions,
    "| attributed", output.scan.attributedTransactions,
    "| unresolved", output.scan.unresolvedTransactions,
    "| stoppedOn", stoppedOn
  );

  if (nextToken) {
    if (nextToken === output.scan.paginationToken) throw new Error("Helius repeated the trade scan pagination token");
    output.scan.paginationToken = nextToken;
  } else {
    if (stoppedOn !== "windowEnd") {
      throw new Error(`Trade scan ended unexpectedly: stoppedOn=${stoppedOn}`);
    }
    output.scan.paginationToken = null;
    output.scan.done = true;
    output.scan.completedAt = new Date().toISOString();
  }
  save();
}

save();
console.log("Trade attribution status:", JSON.stringify({
  done: output.scan.done,
  pages: output.scan.pages,
  transactions: output.scan.transactions,
  swaps: output.scan.swapTransactions,
  attributed: output.scan.attributedTransactions,
  unresolved: output.scan.unresolvedTransactions,
  wallets: Object.keys(output.wallets).length
}));
