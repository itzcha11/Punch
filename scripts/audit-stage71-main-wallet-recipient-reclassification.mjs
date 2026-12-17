import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const CANDIDATES = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const HAWKFI_AUDIT = "trade-attribution-stage70-hawkfi-main-wallet-flow-audit.json";
const OUTPUT = "trade-attribution-stage71-main-wallet-recipient-reclassification.json";
const HAWKFI = "HjbQfdBswHfNgky58weBvuYxWSQGFyJ5B367MbtELSr3";
const MAIN = "4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh";

const report = JSON.parse(fs.readFileSync(CANDIDATES, "utf8"));
const audit = JSON.parse(fs.readFileSync(HAWKFI_AUDIT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832 ||
    audit.mint !== MINT || audit.rows?.length !== 212) {
  throw new Error("Stage 71 inputs are incomplete or mismatched");
}
const candidates = new Map(report.transactions.map(x => [x.signature, x]));
const rows = [];
const labelCounts = {};
let notSigner = 0, ataEvidence = 0, sourceEdgeVerified = 0;
let exactEightPercent = 0, outlierSplit = 0;
let buyInstructionRows = 0, sellInstructionRows = 0, noBuySellRows = 0;
let receivedTotal = 0n, poolInputTotal = 0n;

for (const item of audit.rows) {
  const tx = candidates.get(item.signature);
  if (!tx) throw new Error("Missing candidate transaction " + item.signature);
  const participant = (tx.participantEvidence || []).find(x => x.wallet === MAIN);
  const inbound = (tx.punchTransfers || []).filter(x =>
    x.sourceOwner === HAWKFI && x.destinationOwner === MAIN
  );
  if (!inbound.length) throw new Error("Stage 70 row lacks source-owner transfer evidence " + item.signature);
  const received = inbound.reduce((n,x)=>n+BigInt(x.amountRaw||"0"),0n);
  const poolInput = BigInt(item.hawkFiPunchSentToPumpSwapRaw || "0");
  const sell = item.pumpSwapInstructions.some(x => /^Sell/i.test(x.name));
  const buy = item.pumpSwapInstructions.some(x => /^Buy/i.test(x.name));
  const labels = sell ? "PumpSwap sell" : buy ? "PumpSwap buy" : "no explicit PumpSwap buy/sell";
  labelCounts[labels] = (labelCounts[labels] || 0) + 1;
  if (sell) sellInstructionRows++;
  else if (buy) buyInstructionRows++;
  else noBuySellRows++;
  const isSigner = (tx.signers || []).includes(MAIN) || !!participant?.signer;
  if (!isSigner) notSigner++;
  if (participant?.ataWallet) ataEvidence++;
  sourceEdgeVerified++;
  receivedTotal += received;
  poolInputTotal += poolInput;
  const share = sell && poolInput > 0n ? Number(received)*100/Number(received+poolInput) : null;
  if (share !== null && Math.abs(share-8)<0.00001) exactEightPercent++;
  else if (share !== null) outlierSplit++;

  rows.push({
    signature: item.signature,
    originalDirectionCandidate: tx.direction,
    originalConfidence: tx.confidence,
    originalClassification: tx.classification,
    suggestedWallet: MAIN,
    suggestedWalletIsSigner: isSigner,
    suggestedWalletAtaEvidence: !!participant?.ataWallet,
    incomingPUNCHTransfer: {
      sourceOwner: HAWKFI,
      destinationOwner: MAIN,
      amountRaw: received.toString()
    },
    pumpSwapInstructionType: labels,
    hawkFiPUNCHSentToPumpSwapRaw: poolInput.toString(),
    recipientShareOfCombinedSellOutflowPercent: share,
    reclassification: "intermediary-transfer-recipient-not-established-as-economic-trader",
    reason: "The candidate wallet is the destination of a PUNCH transfer from HawkFi, is not a transaction signer, and the transaction's PumpSwap instruction/transfer path shows the intermediary's trading activity. Positive PUNCH delta alone does not establish this recipient as the buyer."
  });
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Re-evaluation of 212 Stage 54 high-confidence rows in which wallet 4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh receives PUNCH directly from HawkFi intermediary HjbQfdBswHfNgky58weBvuYxWSQGFyJ5B367MbtELSr3. These rows are removed from the buyer/seller candidate count pending independent evidence that the recipient is the economic trader. This is an investigation-only reclassification; production is untouched.",
  method: "Join candidate owner-delta evidence to the full HawkFi transfer audit. Require a direct PUNCH source/destination edge from HjbQfd to the main wallet. Check signer status and program-scoped PumpSwap buy/sell labels. For sell transactions, calculate the recipient's share of combined PUNCH outflows to the main wallet and PumpSwap.",
  sources: { candidateReport: CANDIDATES, hawkFiAudit: HAWKFI_AUDIT },
  summary: {
    rowsReclassifiedOutOfHighConfidenceCandidates: rows.length,
    rowsWhereMainWalletIsSigner: rows.length-notSigner,
    rowsWhereMainWalletIsNotSigner: notSigner,
    rowsWithATAEvidence: ataEvidence,
    rowsWithDirectHawkFiToMainPUNCHTransfer: sourceEdgeVerified,
    pumpSwapSellRows: sellInstructionRows,
    pumpSwapBuyRows: buyInstructionRows,
    noExplicitPumpSwapBuyOrSellRows: noBuySellRows,
    sellRowsWithEightPercentRecipientShare: exactEightPercent,
    sellRowsWithNonEightPercentShare: outlierSplit,
    totalPUNCHReceivedFromHawkFiRaw: receivedTotal.toString(),
    totalPUNCHSentByHawkFiToPumpSwapInSellRowsRaw: poolInputTotal.toString(),
    instructionClassCounts: labelCounts,
    remainingOriginalHighConfidenceCandidates: 1122-rows.length,
    confirmedTransactions: 0,
    productionChanges: 0
  },
  rows
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Stage 71 recipient reclassification:", JSON.stringify(output.summary, null, 2));
console.log("Wrote " + OUTPUT);
if (notSigner !== rows.length || sourceEdgeVerified !== rows.length ||
    sellInstructionRows !== 115 || buyInstructionRows !== 46 || noBuySellRows !== 51 ||
    exactEightPercent !== 114 || outlierSplit !== 1) {
  throw new Error("Stage 71 cohort invariants failed; inspect the evidence before reclassification");
}
