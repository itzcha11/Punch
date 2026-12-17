import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage70-hawkfi-main-wallet-flow-audit.json";
const HAWKFI = "HjbQfdBswHfNgky58weBvuYxWSQGFyJ5B367MbtELSr3";
const MAIN_WALLET = "4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh";
const PUMPSWAP_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const PUMPSWAP_VAULT_OWNER = "FnMRwJWA9N4j4GjdXhvt2DHuS6XC4aCpfubrWbmSHmVT";

const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) {
  throw new Error("Stage 54 input is incomplete or belongs to another mint");
}
const parsed = new Map();
const batchFiles = fs.readdirSync(".")
  .filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json"))
  .sort();
for (const file of batchFiles) {
  const batch = JSON.parse(fs.readFileSync(file, "utf8"));
  if (batch.version !== 1 || batch.mint !== MINT || !Array.isArray(batch.transactions)) {
    throw new Error("Invalid parsed batch: " + file);
  }
  for (const tx of batch.transactions) {
    if (!tx.signature) continue;
    if (parsed.has(tx.signature)) throw new Error("Duplicate parsed signature: " + tx.signature);
    parsed.set(tx.signature, { tx, file });
  }
}
function scopedInstructions(logs) {
  const stack = [];
  const result = [];
  for (const line of logs || []) {
    const invoke = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]/);
    if (invoke) {
      const depth = Number(invoke[2]);
      stack.length = Math.max(0, depth - 1);
      stack[depth - 1] = invoke[1];
      continue;
    }
    const ix = line.match(/^Program log: Instruction:\s*([A-Za-z0-9_]+)/i);
    if (ix) result.push({ programId: stack[stack.length - 1] || null, name: ix[1] });
    const ended = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);
    if (ended) {
      const index = stack.lastIndexOf(ended[1]);
      if (index >= 0) stack.length = index;
    }
  }
  return result;
}
const byType = {};
const ratios = [];
const rows = [];
let missingParsed = 0;
let totalReceived = 0n;
let totalSoldToPool = 0n;
let withPumpSwapSell = 0;
let withPumpSwapBuy = 0;
let withBoth = 0;
let withNeither = 0;
let receivedFromOtherSource = 0;
let receivedAndSoldToPoolSameTx = 0;

for (const tx of report.transactions) {
  const inbound = (tx.punchTransfers || []).filter(e =>
    e.destinationOwner === MAIN_WALLET && e.sourceOwner === HAWKFI
  );
  if (!inbound.length) continue;
  const found = parsed.get(tx.signature);
  if (!found) { missingParsed++; continue; }
  const labels = scopedInstructions(found.tx.logMessages || []);
  const pumpSwapLabels = labels.filter(x => x.programId === PUMPSWAP_PROGRAM);
  const hasSell = pumpSwapLabels.some(x => /^Sell/i.test(x.name));
  const hasBuy = pumpSwapLabels.some(x => /^Buy/i.test(x.name));
  if (hasSell) withPumpSwapSell++;
  if (hasBuy) withPumpSwapBuy++;
  if (hasSell && hasBuy) withBoth++;
  if (!hasSell && !hasBuy) withNeither++;

  const received = inbound.reduce((n,e)=>n+BigInt(e.amountRaw||"0"),0n);
  const poolInput = (tx.punchTransfers || []).filter(e =>
    e.sourceOwner === HAWKFI && e.destinationOwner === PUMPSWAP_VAULT_OWNER
  ).reduce((n,e)=>n+BigInt(e.amountRaw||"0"),0n);
  const poolOutput = (tx.punchTransfers || []).filter(e =>
    e.sourceOwner === PUMPSWAP_VAULT_OWNER && e.destinationOwner === HAWKFI
  ).reduce((n,e)=>n+BigInt(e.amountRaw||"0"),0n);
  totalReceived += received;
  totalSoldToPool += poolInput;
  if (poolInput > 0n) {
    ratios.push(Number(received) / Number(poolInput) * 100);
    receivedAndSoldToPoolSameTx++;
  }
  const classification = tx.classification || "unknown";
  byType[classification] = (byType[classification] || 0) + 1;
  const row = {
    signature: tx.signature,
    classification,
    direction: tx.direction,
    receivedFromHawkFiRaw: received.toString(),
    hawkFiPunchSentToPumpSwapRaw: poolInput.toString(),
    hawkFiPunchReceivedFromPumpSwapRaw: poolOutput.toString(),
    receivedAsPercentOfPumpSwapInput: poolInput > 0n ? Number(received)/Number(poolInput)*100 : null,
    pumpSwapInstructions: pumpSwapLabels,
    sourceAndDestinationEvidence: inbound.map(e=>({
      sourceOwner:e.sourceOwner,destinationOwner:e.destinationOwner,amountRaw:String(e.amountRaw||"0")
    })),
    parsedEvidenceFile: found.file
  };
  rows.push(row);
}
const sorted = ratios.slice().sort((a,b)=>a-b);
const median = sorted.length ? sorted[Math.floor(sorted.length/2)] : null;
const nearTwoOverTwentyThree = ratios.filter(x=>Math.abs(x-(2/23*100))<0.00001).length;
const summary = {
  hawkFiToMainWalletTransactions: rows.length,
  parsedTransactionsMissing: missingParsed,
  transactionsWithPumpSwapSell: withPumpSwapSell,
  transactionsWithPumpSwapBuy: withPumpSwapBuy,
  transactionsWithBothBuyAndSell: withBoth,
  transactionsWithNeitherBuyNorSell: withNeither,
  transactionsWithHawkFiPUNCHAlsoSentToPumpSwap: receivedAndSoldToPoolSameTx,
  totalPUNCHReceivedByMainWalletFromHawkFiRaw: totalReceived.toString(),
  totalPUNCHSentByHawkFiToPumpSwapRaw: totalSoldToPool.toString(),
  ratioObservations: ratios.length,
  ratioNearTwoOverTwentyThreePercent: nearTwoOverTwentyThree,
  ratioMedianPercent: median,
  ratioMinimumPercent: sorted[0] ?? null,
  ratioMaximumPercent: sorted.at(-1) ?? null,
  classificationCounts: byType
};
const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Transaction-level audit of every direct PUNCH transfer from HawkFi intermediary HjbQfdBswHfNgky58weBvuYxWSQGFyJ5B367MbtELSr3 to main wallet 4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh across the 12,832-transaction cohort. Checks whether the same transaction contains PumpSwap buy/sell instructions and PUNCH flows from HawkFi to PumpSwap. A repeated ratio is a pattern, not proof of its contractual or economic meaning. No production writes.",
  method: "Join Stage 54 owner-labelled PUNCH transfer edges with finalized parsed logs. Scope PumpSwap instructions to the PumpSwap program ID rather than relying on instruction names alone. Compare HawkFi-to-main-wallet PUNCH receipts with HawkFi-to-PumpSwap PUNCH inputs. Keep transactions with no pool input and outlier ratios separate.",
  sources: { candidateReport: INPUT, parsedBatchFiles: batchFiles },
  wallets: { hawkFi: HAWKFI, mainWallet: MAIN_WALLET, pumpSwapProgram: PUMPSWAP_PROGRAM, pumpSwapVaultOwner: PUMPSWAP_VAULT_OWNER },
  summary,
  rows
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Stage 70 HawkFi/main-wallet flow audit:", JSON.stringify(summary, null, 2));
console.log("Wrote " + OUTPUT);
if (missingParsed !== 0) throw new Error("Stage 70 parsed transaction coverage is incomplete");
