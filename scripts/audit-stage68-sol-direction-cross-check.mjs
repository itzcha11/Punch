import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage68-sol-direction-cross-check.json";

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

const candidates = report.transactions.filter(tx =>
  tx.classification === "single-wallet-opposite-program-or-pda" &&
  tx.confidence === "high" &&
  tx.suggestedWallet &&
  (tx.direction === "buy" || tx.direction === "sell")
);
if (candidates.length !== 1122) throw new Error("Expected exactly 1,122 Stage 54 high-confidence candidates");

const counts = {
  candidateTransactions: candidates.length,
  parsedTransactionsFound: 0,
  parsedTransactionsMissing: 0,
  candidateWalletSolDeltaPresent: 0,
  candidateWalletSolDeltaZeroOrAbsent: 0,
  feeAdjustedSolDeltaSupportsPunchDirection: 0,
  feeAdjustedSolDeltaContradictsPunchDirection: 0,
  feeAdjustedSolDeltaNeutral: 0,
  buysWithSolOutflow: 0,
  buysWithSolInflow: 0,
  sellsWithSolInflow: 0,
  sellsWithSolOutflow: 0,
  buysWithNoSolMovement: 0,
  sellsWithNoSolMovement: 0,
  transactionsWithSwapInstructionLabels: 0,
  transactionsWithRelevantSwapLogs: 0,
  buyInstructionLabelMentions: 0,
  sellInstructionLabelMentions: 0
};

const examples = [];
const rows = [];
const asBigInt = value => /^-?\d+$/.test(String(value ?? "")) ? BigInt(value) : 0n;
const sign = n => n > 0n ? "inflow" : n < 0n ? "outflow" : "zero";
const relevant = /swap|buy|sell|route|order/i;

for (const candidate of candidates) {
  const found = parsed.get(candidate.signature);
  if (!found) {
    counts.parsedTransactionsMissing++;
    rows.push({
      signature: candidate.signature,
      wallet: candidate.suggestedWallet,
      punchDirection: candidate.direction,
      result: "missing-parsed-transaction"
    });
    continue;
  }
  counts.parsedTransactionsFound++;
  const tx = found.tx;
  const walletDelta = (tx.lamportDeltas || []).find(x => x.account === candidate.suggestedWallet);
  const rawDelta = walletDelta
    ? asBigInt(walletDelta.feeAdjustedDeltaLamports ?? walletDelta.deltaLamports)
    : 0n;
  const solDirection = sign(rawDelta);
  const punchDirection = candidate.direction;
  const matches = (punchDirection === "buy" && solDirection === "outflow") ||
    (punchDirection === "sell" && solDirection === "inflow");

  if (walletDelta) counts.candidateWalletSolDeltaPresent++;
  else counts.candidateWalletSolDeltaZeroOrAbsent++;

  let result = "neutral-no-net-sol-movement";
  if (matches) {
    result = "sol-direction-supports-punch-direction";
    counts.feeAdjustedSolDeltaSupportsPunchDirection++;
  } else if (rawDelta !== 0n) {
    result = "sol-direction-contradicts-punch-direction";
    counts.feeAdjustedSolDeltaContradictsPunchDirection++;
  } else {
    counts.feeAdjustedSolDeltaNeutral++;
  }

  if (punchDirection === "buy") {
    if (solDirection === "outflow") counts.buysWithSolOutflow++;
    else if (solDirection === "inflow") counts.buysWithSolInflow++;
    else counts.buysWithNoSolMovement++;
  } else {
    if (solDirection === "inflow") counts.sellsWithSolInflow++;
    else if (solDirection === "outflow") counts.sellsWithSolOutflow++;
    else counts.sellsWithNoSolMovement++;
  }

  const labels = tx.swapInstructionLabels || [];
  const logs = (tx.logMessages || []).filter(line => relevant.test(line));
  if (labels.length) counts.transactionsWithSwapInstructionLabels++;
  if (logs.length) counts.transactionsWithRelevantSwapLogs++;
  if (labels.some(x => /buy/i.test(x))) counts.buyInstructionLabelMentions++;
  if (labels.some(x => /sell/i.test(x))) counts.sellInstructionLabelMentions++;

  const row = {
    signature: candidate.signature,
    wallet: candidate.suggestedWallet,
    punchDirection,
    punchDeltaRaw: (candidate.participantEvidence || []).find(x => x.wallet === candidate.suggestedWallet)?.deltaRaw || null,
    solDeltaLamports: walletDelta?.deltaLamports ?? "0",
    feeAdjustedSolDeltaLamports: rawDelta.toString(),
    solDirection,
    feePayer: !!walletDelta?.feePayer,
    signer: !!walletDelta?.signer,
    swapInstructionLabels: labels,
    relevantSwapLogs: logs.slice(0, 12),
    parsedEvidenceFile: found.file,
    result
  };
  rows.push(row);
  if (result === "sol-direction-contradicts-punch-direction" && examples.length < 100) examples.push(row);
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Cross-asset direction check of all 1,122 Stage 54 single-owner high-confidence PUNCH candidates using the candidate wallet's net native-SOL lamport movement, fee-adjusted for the transaction fee payer. This is corroborating/contradictory evidence only: rent, wrapped SOL, relayers, and multi-leg routing can make native-SOL movement neutral or misleading. No transaction is promoted to confirmed and no production data is changed.",
  method: "For each candidate, join its finalized parsed transaction, locate the candidate wallet's lamport delta, add back the network fee only when that wallet is the fee payer, and compare the resulting SOL movement sign with the PUNCH owner-delta direction. Preserve neutral, missing, and contradictory cases separately. Capture swap instruction labels and relevant logs for manual inspection.",
  sources: {
    candidateReport: INPUT,
    parsedBatchFiles: batchFiles
  },
  summary: counts,
  contradictionExamples: examples,
  rows
};

fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Stage 68 SOL direction cross-check:", JSON.stringify(counts, null, 2));
console.log("Wrote " + OUTPUT);

if (counts.parsedTransactionsMissing !== 0 ||
    counts.parsedTransactionsFound !== candidates.length) {
  throw new Error("Stage 68 parsed transaction coverage is incomplete");
}
