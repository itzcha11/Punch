import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const helius = JSON.parse(fs.readFileSync("trade-attribution-helius-parsed-events-full.json", "utf8"));
const prior = JSON.parse(fs.readFileSync("trade-attribution-stage54-corrected-wallet-candidate-evaluation.json", "utf8"));
if (helius.transactions?.length !== 12832 || prior.transactions?.length !== 12832) throw new Error("Expected both complete 12,832-row datasets");
const oldBySig = new Map(prior.transactions.map(x => [x.signature, x]));
if (oldBySig.size !== 12832) throw new Error("Prior report signatures are not unique");
const direct = [];
const rolesUser = new Set(["user", "user_transfer_authority", "user_token_authority", "user_source_owner"]);
for (const tx of helius.transactions) {
  if (tx.summaryType !== "swap") continue;
  const isIn = tx.inputMint === MINT, isOut = tx.outputMint === MINT;
  if (isIn === isOut) continue;
  const roles = tx.actorRoles || [];
  const userRoles = roles.filter(r => rolesUser.has(r.role));
  const actorSignerRole = userRoles.some(r => r.isSigner === true);
  const actorIsPriorSigner = !!tx.actor && (tx.priorSigners || []).includes(tx.actor);
  const old = oldBySig.get(tx.signature);
  const ownerDelta = (tx.priorChangedOwners || []).find(x => x.wallet === tx.actor && BigInt(x.deltaRaw || "0") !== 0n);
  const oldParticipant = (old?.participantEvidence || []).find(x => x.wallet === tx.actor && BigInt(x.deltaRaw || "0") !== 0n);
  direct.push({
    signature: tx.signature,
    sourceIndex: tx.sourceIndex,
    actor: tx.actor || null,
    direction: isOut ? "buy" : "sell",
    userRoles: [...new Set(userRoles.map(r => r.role))],
    actorSignerRole,
    actorIsPriorSigner,
    actorHasNonzeroOwnerDelta: !!ownerDelta,
    actorHasOldNonzeroParticipantDelta: !!oldParticipant,
    oldClassification: old?.classification || "missing",
    oldConfidence: old?.confidence || "missing",
    oldWallet: old?.suggestedWallet || null,
    oldDirection: old?.direction || "unknown",
    actorMatchesOldWallet: !!tx.actor && tx.actor === old?.suggestedWallet,
    oldWalletMatchesDirection: !!old?.suggestedWallet && old.direction === (isOut ? "buy" : "sell")
  });
}
const count = fn => direct.filter(fn).length;
const highOld = new Set(prior.transactions.filter(x => x.confidence === "high").map(x => x.signature));
const matchedHigh = direct.filter(x => highOld.has(x.signature));
const summary = {
  sourceRows: helius.transactions.length,
  uniquePriorRows: oldBySig.size,
  directPunchSwapCandidates: direct.length,
  directBuys: count(x => x.direction === "buy"),
  directSells: count(x => x.direction === "sell"),
  overlapWithPriorHighConfidence: matchedHigh.length,
  overlapWithPriorHighConfidenceSameDirection: matchedHigh.filter(x => x.oldDirection === x.direction).length,
  overlapWithPriorHighConfidenceActorEqualsOldWallet: matchedHigh.filter(x => x.actorMatchesOldWallet).length,
  overlapWithPriorHighConfidenceActorHasNonzeroOwnerDelta: matchedHigh.filter(x => x.actorHasNonzeroOwnerDelta).length,
  overlapWithPriorHighConfidenceActorHasOldNonzeroParticipantDelta: matchedHigh.filter(x => x.actorHasOldNonzeroParticipantDelta).length,
  candidatesOutsidePriorHighConfidence: direct.length - matchedHigh.length,
  outsidePriorHighWithUserRole: direct.filter(x => !highOld.has(x.signature) && x.userRoles.length).length,
  outsidePriorHighActorSignerRole: direct.filter(x => !highOld.has(x.signature) && x.actorSignerRole).length,
  outsidePriorHighActorAlsoPriorSigner: direct.filter(x => !highOld.has(x.signature) && x.actorIsPriorSigner).length,
  outsidePriorHighActorNonzeroOwnerDelta: direct.filter(x => !highOld.has(x.signature) && x.actorHasNonzeroOwnerDelta).length,
  outsidePriorHighActorMatchesPriorSuggestedWallet: direct.filter(x => !highOld.has(x.signature) && x.actorMatchesOldWallet).length,
  oldHighConfidenceBaseline: highOld.size,
  oldBuyBaseline: prior.summary.buys,
  oldSellBaseline: prior.summary.sells
};
const report = {
  version: 1,
  createdAt: new Date().toISOString(),
  method: "Signature-level comparison of Helius direct PUNCH swap legs against Stage 54's existing wallet-level evaluation. Helius actor is not assumed to be the trader; wallet match and non-zero PUNCH owner delta are measured separately. Investigation only.",
  summary,
  examples: {
    newWithActorNonzeroDelta: direct.filter(x => !highOld.has(x.signature) && x.actorHasNonzeroOwnerDelta).slice(0,50),
    newWithoutActorOwnerDelta: direct.filter(x => !highOld.has(x.signature) && !x.actorHasNonzeroOwnerDelta).slice(0,50)
  }
};
fs.writeFileSync("trade-attribution-helius-stage54-crosscheck.json", JSON.stringify(report));
console.log(JSON.stringify(summary, null, 2));
