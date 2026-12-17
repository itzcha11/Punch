import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const MAIN = "4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh";
const HAWKFI = "HjbQfdBswHfNgky58weBvuYxWSQGFyJ5B367MbtELSr3";
const CANDIDATES = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const STAGE69 = "trade-attribution-stage69-program-scoped-swap-audit.json";
const STAGE71 = "trade-attribution-stage71-main-wallet-recipient-reclassification.json";
const STAGE72 = "trade-attribution-stage72-residual-sell-contradictions.json";
const OUTPUT = "trade-attribution-stage73-candidate-reconciliation.json";

function readJson(path) { return JSON.parse(fs.readFileSync(path, "utf8")); }
function scopedInstructions(logs) {
  const stack = [], result = [];
  for (const line of logs || []) {
    const invoke = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]/);
    if (invoke) { const depth = Number(invoke[2]); stack.length = Math.max(0, depth - 1); stack[depth - 1] = invoke[1]; continue; }
    const ix = line.match(/^Program log: Instruction:\s*([A-Za-z0-9_]+)/i);
    if (ix) result.push({ programId: stack.at(-1) || null, name: ix[1] });
    const ended = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);
    if (ended) { const index = stack.lastIndexOf(ended[1]); if (index >= 0) stack.length = index; }
  }
  return result;
}
function ownerDelta(tx, wallet) {
  const before = new Map();
  const after = new Map();
  for (const x of tx.prePunchBalances || []) before.set(x.owner, (before.get(x.owner) || 0n) + BigInt(x.amount || "0"));
  for (const x of tx.postPunchBalances || []) after.set(x.owner, (after.get(x.owner) || 0n) + BigInt(x.amount || "0"));
  return ((after.get(wallet) || 0n) - (before.get(wallet) || 0n)).toString();
}
const candidates = readJson(CANDIDATES), stage69 = readJson(STAGE69), stage71 = readJson(STAGE71), stage72 = readJson(STAGE72);
if (candidates.mint !== MINT || candidates.transactions?.length !== 12832) throw new Error("Stage 54 input incomplete");
if (stage69.mint !== MINT || stage69.rows?.length !== 1122) throw new Error("Stage 69 input incomplete");
if (stage71.mint !== MINT || stage71.rows?.length !== 212) throw new Error("Stage 71 input incomplete");
if (stage72.mint !== MINT || stage72.rows?.length !== 2) throw new Error("Stage 72 input incomplete");

const candidateBySignature = new Map(candidates.transactions.map(x => [x.signature, x]));
const stage69BySignature = new Map(stage69.rows.map(x => [x.signature, x]));
const stage71Set = new Set(stage71.rows.map(x => x.signature));
const stage72BySignature = new Map(stage72.rows.map(x => [x.signature, x]));
const parsed = new Map();
const batchFiles = fs.readdirSync(".").filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")).sort();
for (const file of batchFiles) {
  const batch = readJson(file);
  if (batch.version !== 1 || batch.mint !== MINT || !Array.isArray(batch.transactions)) throw new Error("Invalid parsed batch " + file);
  for (const tx of batch.transactions) {
    if (!tx.signature) continue;
    if (parsed.has(tx.signature)) throw new Error("Duplicate parsed signature " + tx.signature);
    parsed.set(tx.signature, { tx, file });
  }
}

const directions = { buy: 0, sell: 0, other: 0 };
for (const row of stage69.rows) directions[row.candidatePunchDirection] = (directions[row.candidatePunchDirection] || 0) + 1;
const hawkRows = stage71.rows.map(row => {
  const candidate = candidateBySignature.get(row.signature);
  const parsedEntry = parsed.get(row.signature);
  if (!candidate || !parsedEntry) throw new Error("Stage 71 signature missing from candidate or parsed source: " + row.signature);
  const inbound = (candidate.punchTransfers || []).filter(x => x.sourceOwner === HAWKFI && x.destinationOwner === MAIN);
  const parsedInbound = (parsedEntry.tx.punchTransfers || []).filter(x => x.sourceOwner === HAWKFI && x.destinationOwner === MAIN);
  const participant = (candidate.participantEvidence || []).find(x => x.wallet === MAIN);
  return {
    signature: row.signature,
    candidateWallet: candidate.suggestedWallet,
    candidateDirection: candidate.direction,
    candidateDeltaRaw: String(participant?.deltaRaw || "0"),
    candidateReportInboundEdges: inbound.length,
    candidateReportInboundRaw: inbound.reduce((n,x)=>n+BigInt(x.amountRaw||"0"),0n).toString(),
    parsedBatchInboundEdges: parsedInbound.length,
    parsedBatchOwnerDeltaRaw: ownerDelta(parsedEntry.tx, MAIN),
    parsedBatchHasTransferCheckedLog: (parsedEntry.tx.logMessages || []).some(x => x.includes("Instruction: TransferChecked")),
    instructionType: row.pumpSwapInstructionType
  };
});
const missingParsedEdges = hawkRows.filter(x => x.parsedBatchInboundEdges === 0);
const allWalletsMain = hawkRows.every(x => x.candidateWallet === MAIN);
const allBuyCandidates = hawkRows.every(x => x.candidateDirection === "buy");
const allHaveCandidateSourceEdges = hawkRows.every(x => x.candidateReportInboundEdges > 0);
const contradictionRows = stage69.rows.filter(r =>
  r.candidatePunchDirection === "buy" &&
  BigInt(r.candidatePunchDeltaRaw || "0") > 0n &&
  (r.pumpSwapInstructions || []).some(x => /^Sell/i.test(x.name))
);
const coveredContradictions = contradictionRows.filter(x => stage71Set.has(x.signature));
const residualContradictions = contradictionRows.filter(x => !stage71Set.has(x.signature));
if (hawkRows.length !== 212 || !allWalletsMain || !allBuyCandidates || !allHaveCandidateSourceEdges) {
  throw new Error("Stage 71 candidate overlap/identity/direction validation failed");
}
if (contradictionRows.length !== 117 || coveredContradictions.length !== 115 || residualContradictions.length !== 2) {
  throw new Error("Stage 69/71 contradiction reconciliation failed");
}

const feeSignature = "W2n61J7KvfiEtG2zt81MWGCLzaRYzK1h5vmLW6NLpi7wzYsJzyngYDykDmJccKj34TMSGxQoiCQ15eAR1Rof4N8";
const routedSignature = "4GW9CPvHwT9HAzp82hkvGy6EUScBXCECohv7EH7XSQkwKzQUKLjFb6x2uR8YH1vtBCiPd1km6YEnhcgru8bc1UA3";
const fee = stage72BySignature.get(feeSignature), routed = stage72BySignature.get(routedSignature);
if (!fee || !routed) throw new Error("Expected residual transaction evidence missing");
const feeInstructions = scopedInstructions(fee.logMessages);
const routedInstructions = scopedInstructions(routed.logMessages);
const feeDelta = ownerDelta({prePunchBalances:fee.prePunchBalances,postPunchBalances:fee.postPunchBalances}, MAIN);
const routedAmount = BigInt(routed.candidate.stage69DeltaRaw);
const routedEdges = routed.allPunchTransfers || [];
const routedChainValid = routedEdges.length === 2 &&
  routedEdges[0].sourceOwner === "FSUXyUKbTJ4A5Ccz5M6Uo4J2myc3RsDKTPU9vZwyeXru" &&
  routedEdges[0].destinationOwner === "6U91aKa8pmMxkJwBCfPTmUEfZi6dHe7DcFq2ALvB2tbB" &&
  routedEdges[1].sourceOwner === "6U91aKa8pmMxkJwBCfPTmUEfZi6dHe7DcFq2ALvB2tbB" &&
  routedEdges[1].destinationOwner === routed.candidate.wallet &&
  routedEdges.every(x => BigInt(x.amountRaw) === routedAmount);
const feeClaimPresent = feeInstructions.some(x => x.programId === "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo" && x.name === "ClaimFee2");
const feeSellSeparate = feeInstructions.some(x => x.programId === "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA" && x.name === "SellV2");
const routedPumpSwapSell = routedInstructions.some(x => x.programId === "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA" && x.name === "SellV2");
const routedDproSwap = routedInstructions.some(x => x.programId === "dPro1D5wiqnGMH8vMDG23jh35btTHoWdyqXjqkqxe8n" && x.name === "Swap");
if (feeDelta !== "143360436" || !feeClaimPresent || !feeSellSeparate || !routedChainValid || !routedPumpSwapSell || !routedDproSwap) {
  throw new Error("Residual transaction evidence did not meet expected owner-delta / instruction / transfer-chain checks");
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Reconciliation of the 1,122 Stage 54 high-confidence candidates after Stage 71 and focused Stage 72 transaction review. Corrects the candidate count using signature-level overlap and separates a Meteora LP fee claim from a routed PUNCH output. Investigation only; no production changes.",
  method: "Join Stage 71 signatures back to Stage 54 candidates and Stage 69 rows; verify the candidate wallet, direction, and source-report transfer edges. Independently compare parsed-batch transfer edges and owner balance deltas. Reconstruct invoking programs from finalized logs for the two Stage 72 residuals. Do not treat a program instruction label as proof of the mint traded by that leg.",
  sources: { candidateReport: CANDIDATES, stage69: STAGE69, stage71: STAGE71, stage72: STAGE72, parsedBatchFiles: batchFiles },
  summary: {
    originalHighConfidenceCandidates: 1122,
    originalBuyCandidates: 1112,
    originalSellCandidates: 10,
    stage71Rows: 212,
    stage71RowsMatchingOriginalCandidates: 212,
    stage71CandidateWalletMatchesMainWallet: allWalletsMain,
    stage71RowsWithBuyDirection: directions.buy ? 212 : 0,
    stage71RowsWithCandidateReportHawkFiInboundEdge: hawkRows.filter(x => x.candidateReportInboundEdges > 0).length,
    stage71RowsWithParsedBatchHawkFiInboundEdge: hawkRows.length - missingParsedEdges.length,
    stage71RowsMissingParsedBatchHawkFiEdge: missingParsedEdges.length,
    stage71MissingParsedEdgeExamples: missingParsedEdges.slice(0, 10),
    stage71SellDirectionContradictionsCovered: coveredContradictions.length,
    stage71OtherRowsRemovedAsHawkFiRecipient: stage71.rows.length - coveredContradictions.length,
    remainingAfterStage71: { buys: 900, sells: 10, total: 910 },
    residualContradictionsAfterStage71: residualContradictions.length,
    residualOne: {
      signature: feeSignature,
      wallet: MAIN,
      punchDeltaRaw: feeDelta,
      punchDeltaTokens: Number(feeDelta) / 1e6,
      meteoraClaimFee2Present: feeClaimPresent,
      separatePumpSwapSellPresent: feeSellSeparate,
      candidateIsSigner: fee.candidate.isSigner,
      directPunchTransfersInParsedTransaction: fee.allPunchTransfers.length,
      classification: "liquidity-fee-claim-recipient-not-a-buy"
    },
    residualTwo: {
      signature: routedSignature,
      wallet: routed.candidate.wallet,
      punchDeltaRaw: routedAmount.toString(),
      punchDeltaTokens: Number(routedAmount) / 1e6,
      candidateIsSigner: routed.candidate.isSigner,
      sourceToIntermediateToRecipientChainVerified: routedChainValid,
      pumpSwapSellLegPresent: routedPumpSwapSell,
      dPro1SwapLegPresent: routedDproSwap,
      classification: "routed-punch-output-recipient-buy-candidate-retained"
    },
    provisionalCandidatesAfterFeeClaimReclassification: { buys: 899, sells: 10, total: 909 },
    confirmedTransactions: 0,
    productionChanges: 0
  },
  hawkFiRecipientValidation: hawkRows,
  residualTransactionEvidence: {
    feeClaim: { signature: feeSignature, programInstructions: feeInstructions, ownerDeltaRaw: feeDelta, signers: fee.signers, punchTransfers: fee.allPunchTransfers },
    routedOutput: { signature: routedSignature, programInstructions: routedInstructions, candidate: routed.candidate, punchTransfers: routedEdges, relatedAddressMetadata: routed.relatedAddressMetadata, signers: routed.signers }
  }
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Stage 73 candidate reconciliation:", JSON.stringify(output.summary, null, 2));
console.log("Wrote " + OUTPUT);
