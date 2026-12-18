import fs from "node:fs";

const input = JSON.parse(fs.readFileSync("input/stage98/trade-attribution-stage98-partial-flow-diagnosis.json", "utf8"));
const mint = input.mint;
const findings = [];

for (const tx of input.findings) {
  const wallet = tx.wallet;
  const walletTokenAccounts = new Set(
    tx.allInstructionSummary
      .filter(ix => ix.parsedType === "createIdempotent" && ix.parsedInfo?.mint === mint && ix.parsedInfo?.wallet === wallet)
      .map(ix => ix.parsedInfo.account)
  );
  for (const leg of tx.matchedLegs || []) {
    if (leg.sourceOwner === wallet) walletTokenAccounts.add(leg.sourceTokenAccount);
    if (leg.destinationOwner === wallet) walletTokenAccounts.add(leg.destinationTokenAccount);
  }

  const topLevelPrograms = new Map(
    tx.allInstructionSummary.filter(ix => ix.topLevel).map(ix => [ix.index, ix.programId])
  );
  const transfers = tx.allInstructionSummary.flatMap(ix => {
    const p = ix.parsedInfo || {};
    if (ix.parsedType !== "transferChecked" || p.mint !== mint) return [];
    const amountRaw = p.tokenAmount?.amount;
    if (!amountRaw) return [];
    const direction = walletTokenAccounts.has(p.destination) ? "incoming" :
      walletTokenAccounts.has(p.source) ? "outgoing" : null;
    if (!direction) return [];
    return [{
      direction, amountRaw, source: p.source, destination: p.destination,
      authority: p.authority || null, topLevel: ix.topLevel, parentIndex: ix.index,
      innerIndex: ix.innerIndex ?? null, parentProgramId: ix.topLevel ? ix.programId : (topLevelPrograms.get(ix.index) || null)
    }];
  });

  const incoming = transfers.filter(x => x.direction === "incoming");
  const outgoing = transfers.filter(x => x.direction === "outgoing");
  const incomingRaw = incoming.reduce((n, x) => n + BigInt(x.amountRaw), 0n);
  const outgoingRaw = outgoing.reduce((n, x) => n + BigInt(x.amountRaw), 0n);
  const signerMatch = (tx.signers || []).includes(wallet);
  const incomingParentPrograms = [...new Set(incoming.map(x => x.parentProgramId).filter(Boolean))];
  const outgoingParentPrograms = [...new Set(outgoing.map(x => x.parentProgramId).filter(Boolean))];
  findings.push({
    signature: tx.signature, wallet, slot: tx.slot, signerMatch,
    walletTokenAccounts: [...walletTokenAccounts],
    incomingTransferCount: incoming.length, outgoingTransferCount: outgoing.length,
    incomingRaw: incomingRaw.toString(), outgoingRaw: outgoingRaw.toString(),
    incomingEqualsExpected: incomingRaw.toString() === tx.expectedIncomingRaw,
    outgoingEqualsExpected: outgoingRaw.toString() === tx.expectedOutgoingRaw,
    incomingEqualsOutgoing: incomingRaw === outgoingRaw,
    incomingParentPrograms, outgoingParentPrograms,
    incoming, outgoing,
    stage94ExpectedIncomingRaw: tx.expectedIncomingRaw,
    stage94ExpectedOutgoingRaw: tx.expectedOutgoingRaw,
    stage94MatchedBuyRaw: tx.buyAmountRaw,
    stage94MatchedSellRaw: tx.sellAmountRaw
  });
}

const summary = {
  transactions: findings.length,
  uniqueWallets: new Set(findings.map(x => x.wallet)).size,
  signerMatches: findings.filter(x => x.signerMatch).length,
  withIncomingAndOutgoingTransfers: findings.filter(x => x.incomingTransferCount && x.outgoingTransferCount).length,
  exactIncomingOutgoingEquality: findings.filter(x => x.incomingEqualsOutgoing).length,
  exactExpectedIncoming: findings.filter(x => x.incomingEqualsExpected).length,
  exactExpectedOutgoing: findings.filter(x => x.outgoingEqualsExpected).length,
  allIncomingAndOutgoingExactlyExpected: findings.filter(x => x.incomingEqualsExpected && x.outgoingEqualsExpected).length,
  productionChanges: 0
};
fs.writeFileSync("trade-attribution-stage99-inner-transfer-validation.json", JSON.stringify({version:1,mint,summary,findings},null,2));
console.log("Stage 99 inner-transfer validation", JSON.stringify(summary,null,2));
