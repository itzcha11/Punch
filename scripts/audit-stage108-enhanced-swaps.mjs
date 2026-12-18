import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is missing");
const INPUT = "input/stage107/trade-attribution-stage107-top-holder-history.json";
const prior = JSON.parse(fs.readFileSync(INPUT, "utf8"));
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
if (prior.mint !== MINT || prior.holders?.length !== 20) throw new Error("Stage 107 report is missing or incomplete");

const endpoint = "https://api-mainnet.helius-rpc.com/v0/transactions/?api-key=" + KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function enhanced(signatures, batchNo) {
  let last;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transactions: signatures }),
        signal: AbortSignal.timeout(45000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status + ": " + (await response.text()).slice(0, 500));
      const body = await response.json();
      if (!Array.isArray(body)) throw new Error("Enhanced API returned a non-array response");
      return body;
    } catch (error) {
      last = error;
      if (attempt < 6) await sleep(Math.min(1000 * (2 ** attempt), 15000));
    }
  }
  throw new Error("Enhanced transaction batch " + batchNo + " failed: " + String(last?.message || last));
}

const bySignature = new Map();
for (const holder of prior.holders) {
  for (const tx of holder.transactions || []) {
    if (tx.punchDeltaTokens !== undefined && tx.err == null) {
      const item = bySignature.get(tx.signature) || { signature: tx.signature, holders: [] };
      item.holders.push({ wallet: holder.wallet, punchDeltaTokens: tx.punchDeltaTokens });
      bySignature.set(tx.signature, item);
    }
  }
}
const candidates = [...bySignature.values()];
const parsed = new Map();
for (let i = 0; i < candidates.length; i += 100) {
  const batch = candidates.slice(i, i + 100);
  console.log("Enhanced transaction batch", Math.floor(i / 100) + 1, "/", Math.ceil(candidates.length / 100), "size", batch.length);
  const response = await enhanced(batch.map(x => x.signature), Math.floor(i / 100) + 1);
  for (const tx of response) if (tx?.signature) parsed.set(tx.signature, tx);
  await sleep(200);
}

const walletRows = [];
let verifiedBuyTokens = 0, verifiedSellTokens = 0, verifiedBuyCount = 0, verifiedSellCount = 0;
let swapCandidates = 0, unresolved = 0, unavailable = 0;
for (const holder of prior.holders) {
  const movements = [];
  let buyTokens = 0, sellTokens = 0, buys = 0, sells = 0;
  for (const movement of holder.transactions || []) {
    if (movement.punchDeltaTokens === undefined || movement.err != null) continue;
    const tx = parsed.get(movement.signature);
    if (!tx) {
      unavailable++;
      movements.push({ signature: movement.signature, punchDeltaTokens: movement.punchDeltaTokens, classification: "unavailable_from_enhanced_api" });
      continue;
    }
    const transfers = (tx.tokenTransfers || []).filter(t => t.mint === MINT);
    const incoming = transfers.some(t => t.toUserAccount === holder.wallet);
    const outgoing = transfers.some(t => t.fromUserAccount === holder.wallet);
    const isSwap = String(tx.type || "").toUpperCase() === "SWAP";
    if (isSwap) swapCandidates++;
    let classification = "unresolved";
    if (isSwap && movement.punchDeltaTokens > 0 && incoming && !outgoing) {
      classification = "buy";
      buyTokens += movement.punchDeltaTokens;
      buys++;
    } else if (isSwap && movement.punchDeltaTokens < 0 && outgoing && !incoming) {
      classification = "sell";
      sellTokens += Math.abs(movement.punchDeltaTokens);
      sells++;
    } else {
      unresolved++;
    }
    movements.push({
      signature: movement.signature,
      punchDeltaTokens: movement.punchDeltaTokens,
      classification,
      heliusType: tx.type || null,
      source: tx.source || null,
      description: tx.description || null,
      punchTransferEvidence: transfers.map(t => ({
        fromUserAccount: t.fromUserAccount || null,
        toUserAccount: t.toUserAccount || null,
        tokenAmount: t.tokenAmount ?? null
      })),
      swapEvidence: tx.events?.swap ? {
        nativeInput: tx.events.swap.nativeInput || null,
        nativeOutput: tx.events.swap.nativeOutput || null,
        tokenInputs: tx.events.swap.tokenInputs || [],
        tokenOutputs: tx.events.swap.tokenOutputs || []
      } : null
    });
  }
  verifiedBuyTokens += buyTokens;
  verifiedSellTokens += sellTokens;
  verifiedBuyCount += buys;
  verifiedSellCount += sells;
  walletRows.push({
    wallet: holder.wallet,
    currentBalanceTokens: holder.currentBalanceTokens,
    recentMovementTransactions: movements.length,
    enhancedSwapCandidates: movements.filter(x => x.heliusType?.toUpperCase() === "SWAP").length,
    verifiedRecentBuys: buys,
    verifiedRecentSells: sells,
    verifiedRecentBuyTokens: buyTokens,
    verifiedRecentSellTokens: sellTokens,
    movements
  });
}
const summary = {
  mint: MINT,
  generatedAt: new Date().toISOString(),
  holdersInspected: walletRows.length,
  uniqueCandidateSignatures: candidates.length,
  enhancedTransactionsReturned: parsed.size,
  heliusSwapTypeTransactions: swapCandidates,
  verifiedRecentBuys: verifiedBuyCount,
  verifiedRecentSells: verifiedSellCount,
  verifiedRecentBuyTokens: verifiedBuyTokens,
  verifiedRecentSellTokens: verifiedSellTokens,
  unresolvedMovements: unresolved,
  unavailableEnhancedTransactions: unavailable,
  method: "Helius Enhanced Transactions API. A recent PUNCH movement is counted as a buy/sell only when Helius labels the transaction SWAP and the PUNCH tokenTransfers explicitly identify the holder as recipient/sender. This is a conservative recent-history subset, not lifetime totals.",
  productionChanges: 0
};
fs.writeFileSync("trade-attribution-stage108-enhanced-swaps.json", JSON.stringify({ version: 1, summary, holders: walletRows }, null, 2));
fs.writeFileSync("trade-attribution-stage108-summary.json", JSON.stringify({ summary, holders: walletRows.map(({ movements, ...x }) => x) }, null, 2));
console.log("STAGE 108 SUMMARY", JSON.stringify(summary, null, 2));
