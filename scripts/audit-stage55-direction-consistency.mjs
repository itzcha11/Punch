import fs from "node:fs";

const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage55-direction-consistency-audit.json";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump" ||
    report.summary?.inspected !== 12832 || report.transactions?.length !== 12832) {
  throw new Error("Stage 54 report is incomplete or belongs to another mint");
}

const counts = {
  inspected: report.transactions.length,
  highConfidence: 0,
  lowConfidence: 0,
  ambiguous: 0,
  highWithMissingSuggestedWallet: 0,
  highWithMissingOwnerEvidence: 0,
  highWithMultipleNonzeroOwnerDeltas: 0,
  highWithZeroOwnerDelta: 0,
  highDirectionMatchesDelta: 0,
  highDirectionConflictsWithDelta: 0,
  highDirectionUnknown: 0,
  highGrossFlowAndNetDeltaSameSign: 0,
  highGrossFlowAndNetDeltaOppositeSign: 0,
  highGrossFlowBalanced: 0,
  buysByDeltaSign: 0,
  sellsByDeltaSign: 0
};
const conflicts = [];
const directionOf = n => n > 0n ? "buy" : n < 0n ? "sell" : "zero";
const asBigInt = value => /^[+-]?\d+$/.test(String(value ?? "")) ? BigInt(value) : 0n;

for (const tx of report.transactions) {
  if (tx.confidence === "high") counts.highConfidence++;
  else if (tx.confidence === "ambiguous") counts.ambiguous++;
  else counts.lowConfidence++;

  if (tx.confidence !== "high") continue;
  if (!tx.suggestedWallet) {
    counts.highWithMissingSuggestedWallet++;
    continue;
  }
  const selected = (tx.participantEvidence || []).find(x => x.wallet === tx.suggestedWallet);
  if (!selected) {
    counts.highWithMissingOwnerEvidence++;
    continue;
  }
  const nonzeroOwners = (tx.participantEvidence || []).filter(x =>
    (tx.ownerCandidates || []).includes(x.wallet) && asBigInt(x.deltaRaw) !== 0n
  );
  if (nonzeroOwners.length > 1) counts.highWithMultipleNonzeroOwnerDeltas++;
  const delta = asBigInt(selected.deltaRaw);
  if (delta === 0n) counts.highWithZeroOwnerDelta++;
  const deltaDirection = directionOf(delta);
  if (deltaDirection === "buy") counts.buysByDeltaSign++;
  else if (deltaDirection === "sell") counts.sellsByDeltaSign++;

  if (deltaDirection === "zero") {
    counts.highDirectionUnknown++;
  } else if (tx.direction === deltaDirection) {
    counts.highDirectionMatchesDelta++;
  } else {
    counts.highDirectionConflictsWithDelta++;
    if (conflicts.length < 100) conflicts.push({
      signature: tx.signature,
      wallet: tx.suggestedWallet,
      stage54Direction: tx.direction,
      correctedOwnerDeltaDirection: deltaDirection,
      correctedOwnerDeltaRaw: delta.toString(),
      incomingRaw: selected.incomingRaw,
      outgoingRaw: selected.outgoingRaw,
      classification: tx.classification
    });
  }

  const incoming = asBigInt(selected.incomingRaw);
  const outgoing = asBigInt(selected.outgoingRaw);
  const grossDirection = directionOf(incoming - outgoing);
  if (grossDirection === "zero") counts.highGrossFlowBalanced++;
  else if (grossDirection === deltaDirection) counts.highGrossFlowAndNetDeltaSameSign++;
  else counts.highGrossFlowAndNetDeltaOppositeSign++;
}

const output = {
  version: 1,
  mint: report.mint,
  createdAt: new Date().toISOString(),
  scope: "independent consistency check of Stage 54 high-confidence candidate directions against corrected aggregated PUNCH owner-delta signs; read-only investigation evidence, no production writes",
  source: INPUT,
  counts,
  conflictExamples: conflicts
};
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
if (counts.highWithMissingSuggestedWallet || counts.highWithMissingOwnerEvidence ||
    counts.highWithMultipleNonzeroOwnerDeltas || counts.highWithZeroOwnerDelta) {
  throw new Error("Stage 54 high-confidence selection invariants failed");
}
