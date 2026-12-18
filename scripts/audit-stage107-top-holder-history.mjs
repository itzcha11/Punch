import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is missing");
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const DECIMALS = 6;
const INPUT = "input/stage106/trade-attribution-stage106-holder-trade-join.json";
const prior = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (prior.mint !== MINT || prior.holders?.length !== 1353) throw new Error("Stage 106 holder join is missing or incomplete");

const rpc = "https://mainnet.helius-rpc.com/?api-key=" + KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(method, params, id) {
  let last;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(30000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const body = await response.json();
      if (body.error) throw new Error(body.error.message || JSON.stringify(body.error));
      return body.result;
    } catch (error) {
      last = error;
      if (attempt < 6) await sleep(Math.min(1000 * (2 ** attempt), 15000));
    }
  }
  throw new Error(method + " failed for " + id + ": " + String(last?.message || last));
}
const targets = prior.holders.slice(0, 20);
const results = [];
const fmt = raw => Number(raw) / (10 ** DECIMALS);
for (let i = 0; i < targets.length; i++) {
  const holder = targets[i];
  console.log("Inspecting top holder", i + 1, "/", targets.length, holder.wallet, holder.currentBalanceTokens);
  const signatures = await call("getSignaturesForAddress", [holder.wallet, { limit: 100 }], "stage107-sigs-" + i);
  if (!Array.isArray(signatures)) throw new Error("Malformed signature list for " + holder.wallet);
  const transactions = [];
  let positiveRaw = 0n, negativeRaw = 0n, txWithDelta = 0;
  for (let j = 0; j < signatures.length; j++) {
    const sig = signatures[j].signature;
    const tx = await call("getTransaction", [sig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }], "stage107-tx-" + i + "-" + j);
    if (!tx || !tx.meta) {
      transactions.push({ signature: sig, status: "unavailable" });
      await sleep(100);
      continue;
    }
    const deltas = new Map();
    for (const b of (tx.meta.preTokenBalances || [])) if (b.mint === MINT && b.owner === holder.wallet) {
      deltas.set(b.accountIndex, (deltas.get(b.accountIndex) || 0n) - BigInt(b.uiTokenAmount?.amount || "0"));
    }
    for (const b of (tx.meta.postTokenBalances || [])) if (b.mint === MINT && b.owner === holder.wallet) {
      deltas.set(b.accountIndex, (deltas.get(b.accountIndex) || 0n) + BigInt(b.uiTokenAmount?.amount || "0"));
    }
    const delta = [...deltas.values()].reduce((a,b)=>a+b,0n);
    if (delta !== 0n) {
      txWithDelta++;
      if (delta > 0n) positiveRaw += delta; else negativeRaw += -delta;
      transactions.push({ signature: sig, slot: tx.slot, blockTime: tx.blockTime || null, punchDeltaRaw: delta.toString(), punchDeltaTokens: fmt(delta), feeLamports: tx.meta.fee ?? null, err: tx.meta.err ?? null });
    }
    await sleep(100);
  }
  results.push({
    wallet: holder.wallet,
    currentBalanceTokens: holder.currentBalanceTokens,
    verifiedBuys: holder.verifiedBuys,
    verifiedSells: holder.verifiedSells,
    verifiedBuyTokens: holder.verifiedBuyTokens,
    verifiedSellTokens: holder.verifiedSellTokens,
    signaturesFetched: signatures.length,
    newestSignature: signatures[0]?.signature || null,
    oldestSignature: signatures.at(-1)?.signature || null,
    oldestBlockTime: signatures.at(-1)?.blockTime || null,
    transactionsWithPunchBalanceDelta: txWithDelta,
    observedPunchInflowsTokens: fmt(positiveRaw),
    observedPunchOutflowsTokens: fmt(negativeRaw),
    transactions
  });
  await sleep(250);
}
const summary = {
  mint: MINT,
  generatedAt: new Date().toISOString(),
  holdersInspected: results.length,
  signatureLimitPerHolder: 100,
  signaturesFetched: results.reduce((n,x)=>n+x.signaturesFetched,0),
  transactionsWithPunchBalanceDelta: results.reduce((n,x)=>n+x.transactionsWithPunchBalanceDelta,0),
  observedPunchInflowsTokens: results.reduce((n,x)=>n+x.observedPunchInflowsTokens,0),
  observedPunchOutflowsTokens: results.reduce((n,x)=>n+x.observedPunchOutflowsTokens,0),
  warning: "This is a capped recent-history scan of the 20 largest current holders. PUNCH balance inflows/outflows include transfers and other token movements, not just buys/sells. Do not treat these totals as swap volume or lifetime trading totals.",
  productionChanges: 0
};
const report = {
  version: 1, mint: MINT, generatedAt: new Date().toISOString(),
  scope: "Stage 107 recent-history scan of the 20 largest current PUNCH holders. Fetches up to 100 recent signatures per wallet and inspects transaction token-balance deltas for the PUNCH mint only. No production changes.",
  method: "Helius getSignaturesForAddress followed by getTransaction jsonParsed. PUNCH deltas are summed across token accounts owned by each holder. Inflows/outflows are reported separately and are not labelled buys/sells because transfers can produce the same balance changes.",
  summary, holders: results
};
fs.writeFileSync("trade-attribution-stage107-top-holder-history.json", JSON.stringify(report, null, 2));
fs.writeFileSync("trade-attribution-stage107-summary.json", JSON.stringify({ summary, holders: results.map(({transactions,...h})=>h) }, null, 2));
console.log("STAGE 107 SUMMARY", JSON.stringify(summary, null, 2));
