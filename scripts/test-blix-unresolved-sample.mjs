import fs from "node:fs";
import { parseSwap } from "solana-swap-parser";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const input = JSON.parse(fs.readFileSync("trade-attribution-helius-parsed-events-full.json", "utf8"));
if (!Array.isArray(input.transactions) || input.transactions.length !== 12832) {
  throw new Error("Expected the preserved 12,832-transaction Helius dataset");
}
if (!process.env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY secret is missing");

const rpcUrl = `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
const candidates = input.transactions.filter(tx =>
  tx.summaryType === "swap" &&
  ((tx.inputMint === MINT) !== (tx.outputMint === MINT))
);

// Keep a balanced, reproducible sample spread across both PUNCH directions.
function spreadSample(rows, count) {
  if (rows.length <= count) return rows;
  return Array.from({ length: count }, (_, i) => rows[Math.floor(i * (rows.length - 1) / (count - 1))]);
}
const buys = spreadSample(candidates.filter(tx => tx.outputMint === MINT), 25);
const sells = spreadSample(candidates.filter(tx => tx.inputMint === MINT), 25);
const sample = [...buys, ...sells];
const results = [];

for (const tx of sample) {
  try {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: tx.signature,
        method: "getTransaction",
        params: [tx.signature, {
          encoding: "jsonParsed",
          commitment: "confirmed",
          maxSupportedTransactionVersion: 1
        }]
      })
    });
    if (!response.ok) throw new Error(`Helius HTTP ${response.status}`);
    const rpc = await response.json();
    if (rpc.error) throw new Error(rpc.error.message || JSON.stringify(rpc.error));
    if (!rpc.result) throw new Error("Transaction not found by Helius");
    const parsed = parseSwap(rpc.result);
    const actorParsed = tx.actor ? parseSwap(rpc.result, { wallet: tx.actor }) : null;
    results.push({
      signature: tx.signature,
      expectedDirection: tx.outputMint === MINT ? "buy" : "sell",
      heliusActor: tx.actor || null,
      heliusActorRoles: (tx.actorRoles || []).map(x => x.role),
      blixType: parsed?.type || "not-found",
      blixWallet: parsed?.wallet || null,
      blixBoughtMint: parsed?.bought?.mint || null,
      blixSoldMint: parsed?.sold?.mint || null,
      blixOthers: parsed?.others || [],
      actorBlixType: actorParsed?.type || null,
      actorBlixWallet: actorParsed?.wallet || null,
      actorBlixBoughtMint: actorParsed?.bought?.mint || null,
      actorBlixSoldMint: actorParsed?.sold?.mint || null,
      actorBlixBoughtAmount: actorParsed?.bought?.amount || null,
      actorBlixSoldAmount: actorParsed?.sold?.amount || null,
      dex: parsed?.dex || null,
      error: null
    });
  } catch (error) {
    results.push({ signature: tx.signature, expectedDirection: tx.outputMint === MINT ? "buy" : "sell", error: String(error.message || error) });
  }
}

const report = {
  version: 1,
  createdAt: new Date().toISOString(),
  method: "Blix solana-swap-parser run against 50 unresolved PUNCH swap signatures using Helius RPC. Fee-payer result and alternative balance-change participants are retained separately; no wallet is automatically promoted to confirmed.",
  datasetRows: input.transactions.length,
  eligiblePunchSwaps: candidates.length,
  sampleSize: sample.length,
  sampleBuyCount: buys.length,
  sampleSellCount: sells.length,
  summary: {
    fetched: results.filter(x => !x.error && x.blixType !== "not-found").length,
    unavailable: results.filter(x => x.blixType === "not-found").length,
    errors: results.filter(x => x.error).length,
    feePayerNoneWithOthers: results.filter(x => x.blixType === "none" && x.blixOthers?.length).length,
    blixDirectPunchBuy: results.filter(x => x.blixType === "buy" && x.blixBoughtMint === MINT).length,
    blixDirectPunchSell: results.filter(x => x.blixType === "sell" && x.blixSoldMint === MINT).length,
    heliusActorAppearsInBlixOthers: results.filter(x => x.heliusActor && x.blixOthers?.some(o => o.wallet === x.heliusActor)).length,
    actorWalletDirectPunchBuy: results.filter(x => x.actorBlixType === "buy" && x.actorBlixBoughtMint === MINT).length,
    actorWalletDirectPunchSell: results.filter(x => x.actorBlixType === "sell" && x.actorBlixSoldMint === MINT).length,
    actorWalletTransfer: results.filter(x => x.actorBlixType === "transfer").length,
    actorWalletNone: results.filter(x => x.actorBlixType === "none").length,
    actorWalletPunchSwap: results.filter(x => x.actorBlixType === "swap" && (x.actorBlixBoughtMint === MINT || x.actorBlixSoldMint === MINT)).length
  },
  results
};
fs.writeFileSync("trade-attribution-blix-50-sample.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.summary, null, 2));
