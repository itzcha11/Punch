import fs from "node:fs";
import path from "node:path";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED_FILE = "trade-attribution-unresolved.json";
const BASE_FILE = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-rule-evaluation.json";
const unresolvedSource = JSON.parse(fs.readFileSync(UNRESOLVED_FILE, "utf8"));
const base = JSON.parse(fs.readFileSync(BASE_FILE, "utf8"));
if (base.version !== 1 || base.mint !== MINT || unresolvedSource.version !== 1 || unresolvedSource.mint !== MINT) {
  throw new Error("Input version or mint mismatch");
}

const parsedBySignature = new Map();
function addFile(file, isBatch = false) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.version !== 1 || data.mint !== MINT || !Array.isArray(data.transactions)) {
    throw new Error(`Invalid parsed evidence file: ${file}`);
  }
  for (const tx of data.transactions) {
    if (!tx.signature) continue;
    const prior = parsedBySignature.get(tx.signature);
    if (prior && JSON.stringify(prior) !== JSON.stringify(tx)) {
      if (!isBatch) continue;
      // The complete indexed backfill is authoritative over the earlier
      // stratified sample when the same signature appears in both.
    }
    if (!prior || isBatch) parsedBySignature.set(tx.signature, tx);
  }
}
addFile(BASE_FILE);
const batchFiles = fs.readdirSync(".").filter(name => name.startsWith("trade-attribution-parsed-batch-") && name.endsWith(".json")).sort();
if (!batchFiles.length) throw new Error("No parsed batch evidence files found");
for (const file of batchFiles) addFile(file, true);

const expected = unresolvedSource.unresolved || [];
const expectedSignatures = new Set(expected.map(item => item.signature).filter(Boolean));
const missing = expected.filter(item => item.signature && !parsedBySignature.has(item.signature));
const extra = [...parsedBySignature.keys()].filter(signature => !expectedSignatures.has(signature));
const transactions = expected.map(item => parsedBySignature.get(item.signature)).filter(Boolean).filter(tx => !tx.error);

function allInstructions(tx) {
  return [...(tx.instructions || []), ...(tx.innerInstructions || []).flatMap(group => group.instructions || [])];
}
function evaluate(tx) {
  const signers = new Set(tx.signers || []);
  const ataWallets = new Set();
  const authorities = new Set();
  const punchTransfers = [];
  for (const ix of allInstructions(tx)) {
    const info = ix.parsed?.info || {};
    if (ix.program === "spl-associated-token-account" &&
        /^(create|createIdempotent)$/.test(ix.parsed?.type || "") && info.wallet) ataWallets.add(info.wallet);
    if (ix.program === "spl-token" && ["transfer", "transferChecked"].includes(ix.parsed?.type) && info.mint === MINT) {
      if (info.authority) authorities.add(info.authority);
      punchTransfers.push({
        authority: info.authority || null, source: info.source || null, destination: info.destination || null,
        sourceOwner: tx.prePunchBalances?.concat(tx.postPunchBalances || []).find(x => x.account === info.source)?.owner || null,
        destinationOwner: tx.prePunchBalances?.concat(tx.postPunchBalances || []).find(x => x.account === info.destination)?.owner || null,
        rawAmount: String(info.tokenAmount?.amount ?? info.amount ?? "")
      });
    }
  }
  const candidates = [...authorities].filter(authority => signers.has(authority) || ataWallets.has(authority));
  const deltas = new Map((tx.ownerDeltas || []).map(item => [item.owner, BigInt(item.deltaRaw)]));
  const candidate = candidates.length === 1 ? candidates[0] : null;
  const candidateDelta = candidate ? (deltas.get(candidate) ?? 0n) : null;
  const labels = tx.swapInstructionLabels || [];
  const hasBuy = labels.some(label => /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(label));
  const hasSell = labels.some(label => /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(label));
  let direction = "unknown";
  let directionEvidence = "no-unambiguous-direction";
  if (hasBuy !== hasSell) {
    direction = hasBuy ? "buy" : "sell";
    directionEvidence = "explicit-instruction-label";
  } else if (candidate && candidateDelta !== 0n) {
    direction = candidateDelta > 0n ? "buy" : "sell";
    directionEvidence = "candidate-owner-balance-delta";
  }
  return {
    signature: tx.signature, category: tx.category || null, instructionLabels: labels,
    candidateCount: candidates.length, candidates, selectedWallet: candidate,
    candidateOwnerDeltaRaw: candidateDelta === null ? null : candidateDelta.toString(),
    direction, directionEvidence, signers: [...signers], ataWallets: [...ataWallets],
    punchTransferCount: punchTransfers.length, punchTransfers, ownerDeltas: tx.ownerDeltas || []
  };
}
const evaluations = transactions.map(evaluate);
const counts = {
  expectedUnresolved: expected.length,
  parsedUniqueSignatures: parsedBySignature.size,
  matchedExpectedSignatures: expectedSignatures.size - missing.length,
  missingEvidence: missing.length,
  extraEvidence: extra.length,
  inspected: evaluations.length,
  uniqueActor: evaluations.filter(x => x.candidateCount === 1).length,
  ambiguousActor: evaluations.filter(x => x.candidateCount > 1).length,
  noActorEvidence: evaluations.filter(x => x.candidateCount === 0).length,
  buys: evaluations.filter(x => x.direction === "buy").length,
  sells: evaluations.filter(x => x.direction === "sell").length,
  unknownDirection: evaluations.filter(x => x.direction === "unknown").length,
  uniqueActorAndDirection: evaluations.filter(x => x.candidateCount === 1 && x.direction !== "unknown").length,
  actorEvidenceSources: { signerOrAtaAuthority: evaluations.filter(x => x.candidateCount > 0).length }
};
const report = {
  version: 2, mint: MINT, createdAt: new Date().toISOString(),
  source: { unresolvedFile: UNRESOLVED_FILE, expectedUnresolved: expected.length, baseFile: BASE_FILE, batchFiles },
  method: "Conservative attribution: a PUNCH transfer authority must also be a transaction signer or an ATA-create wallet. Fee payer alone is not evidence. Ambiguous actors and directions remain unresolved.",
  counts,
  coverage: { complete: missing.length === 0, missingSignatures: missing.map(x => x.signature), extraSignatures: extra },
  evaluations
};
fs.writeFileSync(OUTPUT, JSON.stringify(report));
console.log("Full parsed attribution evaluation:", JSON.stringify(counts));
console.log("Wrote", OUTPUT);
if (missing.length) console.log("Evidence gaps remain; capture the listed unresolved signatures before treating this as a complete evaluation.");
