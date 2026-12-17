import fs from "node:fs";

const INPUT = "trade-attribution-helius-parsed-events-full.json";
const OUTPUT = "trade-attribution-helius-full-attribution-evaluation.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const USER_ROLES = new Set(["user", "user_transfer_authority", "user_token_authority", "user_source_owner"]);

const data = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (data.version !== 1 || data.mint !== MINT || !Array.isArray(data.transactions)) {
  throw new Error("Invalid Helius full evidence");
}
if (data.transactions.length !== 12832 || data.counts?.returned !== 12832 ||
    data.counts?.missing !== 0 || data.counts?.parserErrors !== 0) {
  throw new Error("Full evidence completeness validation failed");
}

const seen = new Set();
const evaluations = [];
for (const tx of data.transactions) {
  if (!tx.signature || seen.has(tx.signature)) {
    throw new Error(`Missing or duplicate signature at source index ${tx.sourceIndex}`);
  }
  seen.add(tx.signature);
  if (tx.summaryType !== "swap") continue;

  const inputIsPunch = tx.inputMint === MINT;
  const outputIsPunch = tx.outputMint === MINT;
  // PUNCH must be the actual swap input or output. A routed intermediate
  // PUNCH transfer is not, by itself, a buy or sell.
  if (inputIsPunch === outputIsPunch) continue;

  const direction = outputIsPunch ? "buy" : "sell";
  const roles = [...new Set((tx.actorRoles || []).map(x => x.role).filter(Boolean))];
  const explicitUserRoles = roles.filter(role => USER_ROLES.has(role));
  const actorIsSigner = !!tx.actor && (tx.priorSigners || []).includes(tx.actor);
  let evidenceTier = "actor-only-review";
  if (explicitUserRoles.length && actorIsSigner) evidenceTier = "strong-role-and-signer";
  else if (explicitUserRoles.length) evidenceTier = "role-supported-review";
  else if (actorIsSigner) evidenceTier = "signer-only-review";

  evaluations.push({
    sourceIndex: tx.sourceIndex,
    signature: tx.signature,
    wallet: tx.actor,
    direction,
    protocol: tx.protocol,
    summary: tx.summaryDescription,
    actorRoles: roles,
    explicitUserRoles,
    actorIsSigner,
    feePayer: tx.feePayer,
    feePayerIsActor: !!tx.actor && tx.feePayer === tx.actor,
    priorChangedOwnerMatch: (tx.priorChangedOwners || []).some(x => x.wallet === tx.actor),
    evidenceTier
  });
}

const count = predicate => evaluations.filter(predicate).length;
const counts = {
  parsedTransactions: data.transactions.length,
  uniqueSignatures: seen.size,
  directPunchSwapCandidates: evaluations.length,
  buys: count(x => x.direction === "buy"),
  sells: count(x => x.direction === "sell"),
  strongRoleAndSigner: count(x => x.evidenceTier === "strong-role-and-signer"),
  roleSupportedReview: count(x => x.evidenceTier === "role-supported-review"),
  signerOnlyReview: count(x => x.evidenceTier === "signer-only-review"),
  actorOnlyReview: count(x => x.evidenceTier === "actor-only-review"),
  explicitUserRoleTotal: count(x => x.explicitUserRoles.length > 0),
  actorAlsoSignerTotal: count(x => x.actorIsSigner),
  actorMatchesPriorChangedOwners: count(x => x.priorChangedOwnerMatch),
  feePayerEqualsActor: count(x => x.feePayerIsActor)
};

const report = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  source: INPUT,
  method: "Investigation-only. Direct PUNCH swap candidates require a Helius swap with PUNCH as actual input or output. Evidence tiers distinguish explicit DEX user roles and signer overlap. These are candidates, not independently confirmed trades; PUNCH appearing only in routed transfers is not counted as a direct trade.",
  counts,
  evaluations
};
fs.writeFileSync(OUTPUT, JSON.stringify(report));
console.log("Helius full attribution evaluation:", JSON.stringify(counts, null, 2));
console.log("Wrote", OUTPUT);
