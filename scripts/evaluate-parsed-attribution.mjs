import fs from "node:fs";

const INPUT = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-rule-evaluation.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const source = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (source.version !== 1 || source.mint !== MINT) {
  throw new Error("Parsed diagnostics version or mint mismatch");
}

function allInstructions(tx) {
  return [
    ...(tx.instructions || []),
    ...(tx.innerInstructions || []).flatMap(group => group.instructions || [])
  ];
}

function evaluate(tx) {
  const signers = new Set(tx.signers || []);
  const ataWallets = new Set();
  const authorities = new Set();
  const punchTransfers = [];

  for (const ix of allInstructions(tx)) {
    const info = ix.parsed?.info || {};
    if (ix.program === "spl-associated-token-account" &&
        /^(create|createIdempotent)$/.test(ix.parsed?.type || "") &&
        info.wallet) {
      ataWallets.add(info.wallet);
    }
    if (ix.program === "spl-token" &&
        ["transfer", "transferChecked"].includes(ix.parsed?.type)) {
      if (info.mint === MINT) {
        if (info.authority) authorities.add(info.authority);
        punchTransfers.push({
          authority: info.authority || null,
          source: info.source || null,
          destination: info.destination || null,
          rawAmount: String(info.tokenAmount?.amount ?? info.amount ?? "")
        });
      }
    }
  }

  // Strong actor evidence: the authority of an actual PUNCH token transfer
  // is also either a transaction signer or the wallet named by an ATA create.
  // Fee payers alone are never considered.
  const candidates = [...authorities].filter(authority =>
    signers.has(authority) || ataWallets.has(authority)
  );

  const deltas = new Map((tx.ownerDeltas || []).map(item =>
    [item.owner, BigInt(item.deltaRaw)]
  ));
  const candidate = candidates.length === 1 ? candidates[0] : null;
  const candidateDelta = candidate ? (deltas.get(candidate) ?? 0n) : null;

  const labels = tx.swapInstructionLabels || [];
  const hasBuy = labels.some(label =>
    /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(label)
  );
  const hasSell = labels.some(label =>
    /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(label)
  );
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
    signature: tx.signature,
    category: tx.category || null,
    instructionLabels: labels,
    candidateCount: candidates.length,
    candidates,
    selectedWallet: candidate,
    candidateOwnerDeltaRaw: candidateDelta === null ? null : candidateDelta.toString(),
    direction,
    directionEvidence,
    signers: [...signers],
    ataWallets: [...ataWallets],
    punchTransferCount: punchTransfers.length,
    punchTransfers,
    ownerDeltas: tx.ownerDeltas || []
  };
}

const evaluations = (source.transactions || [])
  .filter(tx => !tx.error)
  .map(evaluate);
const counts = {
  inspected: evaluations.length,
  uniqueActor: evaluations.filter(x => x.candidateCount === 1).length,
  ambiguousActor: evaluations.filter(x => x.candidateCount > 1).length,
  noActorEvidence: evaluations.filter(x => x.candidateCount === 0).length,
  buys: evaluations.filter(x => x.direction === "buy").length,
  sells: evaluations.filter(x => x.direction === "sell").length,
  unknownDirection: evaluations.filter(x => x.direction === "unknown").length,
  uniqueActorAndDirection: evaluations.filter(x =>
    x.candidateCount === 1 && x.direction !== "unknown"
  ).length,
  actorEvidenceSources: {
    signerOrAtaAuthority: evaluations.filter(x => x.candidateCount > 0).length
  }
};

const report = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  source: {
    createdAt: source.createdAt,
    selected: source.selected,
    found: source.found,
    missing: source.missing,
    unresolvedInFullScan: source.source?.unresolved
  },
  method: "A PUNCH transfer authority must also be a transaction signer or an ATA-create wallet. Fee payer alone is not evidence. Ambiguous actors and directions remain unresolved.",
  counts,
  evaluations
};

fs.writeFileSync(OUTPUT, JSON.stringify(report));
console.log("Parsed attribution rule evaluation:", JSON.stringify(counts));
console.log("Wrote", OUTPUT);
