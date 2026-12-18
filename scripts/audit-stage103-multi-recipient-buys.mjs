import fs from "node:fs";

const stage102 = JSON.parse(fs.readFileSync("input/stage102/trade-attribution-stage102-full-dataset-reconciliation.json", "utf8"));
const stage93 = JSON.parse(fs.readFileSync("input/stage93/trade-attribution-stage93-final-verified-ledger.json", "utf8"));
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";

if (stage102.mint !== MINT || stage102.summary?.sourceTransactions !== 12832 ||
    stage102.remainingRows?.length !== 5651) throw new Error("Invalid Stage 102 full-dataset input");
if (stage93.mint !== MINT || stage93.trades?.length !== 831 ||
    stage93.summary?.confirmedUniqueTransactions !== 831) throw new Error("Invalid Stage 93 verified ledger");

const rows = stage102.remainingRows.filter(x => x.sourceClassification === "ambiguous-multiple-nonzero-oncurve-owners");
if (rows.length !== 36) throw new Error("Expected exactly 36 multiple-owner rows");

const verifiedCounts = new Map();
for (const trade of stage93.trades) verifiedCounts.set(trade.wallet, (verifiedCounts.get(trade.wallet) || 0) + 1);

const secondaryCounts = new Map();
const primaryCounts = new Map();
const results = [];
for (const tx of rows) {
  const participants = (tx.evidence?.participantEvidence || [])
    .filter(x => BigInt(x.deltaRaw || "0") !== 0n)
    .map(x => ({ ...x, amount: BigInt(x.deltaRaw) }))
    .sort((a, b) => a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1);
  if (participants.length < 2) throw new Error("Expected multiple nonzero owners: " + tx.signature);
  const total = participants.reduce((n, x) => n + x.amount, 0n);
  const primary = participants[0];
  const secondary = participants.slice(1);
  const secondaryRaw = secondary.reduce((n, x) => n + x.amount, 0n);
  const secondaryWallets = secondary.map(x => x.wallet);
  for (const wallet of secondaryWallets) secondaryCounts.set(wallet, (secondaryCounts.get(wallet) || 0) + 1);
  primaryCounts.set(primary.wallet, (primaryCounts.get(primary.wallet) || 0) + 1);
  results.push({
    signature: tx.signature,
    slot: tx.slot,
    directionCandidate: tx.directionCandidate,
    sourceClassification: tx.sourceClassification,
    primaryRecipient: primary.wallet,
    primaryAmountRaw: primary.amount.toString(),
    primaryHistoricalVerifiedTradeCount: verifiedCounts.get(primary.wallet) || 0,
    secondaryRecipients: secondary.map(x => ({
      wallet: x.wallet,
      amountRaw: x.amount.toString(),
      historicalVerifiedTradeCount: verifiedCounts.get(x.wallet) || 0
    })),
    primarySharePercent: Number((Number(primary.amount) / Number(total) * 100).toFixed(6)),
    secondarySharePercent: Number((Number(secondaryRaw) / Number(total) * 100).toFixed(6)),
    totalRecipientAmountRaw: total.toString(),
    signerWallets: tx.signers || [],
    transferEdges: tx.punchTransfers || [],
    decision: "candidate-split-not-promoted",
    reason: "Multiple nonzero on-curve recipients exist. Repeated secondary-recipient patterns and historical verified-wallet overlap are supporting clues, not proof that the secondary recipient is a fee or that the primary recipient is the sole economic buyer."
  });
}
const secondarySummary = [...secondaryCounts.entries()]
  .map(([wallet, count]) => ({ wallet, transactionCount: count, historicalVerifiedTradeCount: verifiedCounts.get(wallet) || 0 }))
  .sort((a, b) => b.transactionCount - a.transactionCount);
const primarySummary = [...primaryCounts.entries()]
  .map(([wallet, count]) => ({ wallet, transactionCount: count, historicalVerifiedTradeCount: verifiedCounts.get(wallet) || 0 }))
  .sort((a, b) => b.transactionCount - a.transactionCount);
const summary = {
  sourceTransactions: 12832,
  targetTransactions: rows.length,
  allHaveBuyDirectionCandidate: rows.every(x => x.directionCandidate === "buy"),
  uniquePrimaryRecipients: primaryCounts.size,
  uniqueSecondaryRecipients: secondaryCounts.size,
  rowsWhosePrimaryRecipientAppearsInVerifiedLedger: results.filter(x => x.primaryHistoricalVerifiedTradeCount > 0).length,
  rowsWhosePrimaryRecipientHasNoPriorVerifiedLedgerEntry: results.filter(x => x.primaryHistoricalVerifiedTradeCount === 0).length,
  rowsWithOneSecondaryRecipient: results.filter(x => x.secondaryRecipients.length === 1).length,
  rowsWithMultipleSecondaryRecipients: results.filter(x => x.secondaryRecipients.length > 1).length,
  rowsWithPrimaryShareAtLeast95Percent: results.filter(x => x.primarySharePercent >= 95).length,
  rowsWithPrimaryShareAtLeast99Percent: results.filter(x => x.primarySharePercent >= 99).length,
  repeatedSecondaryRecipients: secondarySummary,
  repeatedPrimaryRecipients: primarySummary,
  transactionsPromotedToVerifiedTrades: 0,
  productionChanges: 0
};
const output = {
  version: 1,
  mint: MINT,
  generatedAt: new Date().toISOString(),
  scope: "Investigation-only analysis of the 36 Stage 102 transactions with multiple nonzero on-curve PUNCH recipients. Compares recipient split patterns and recipient wallets against the Stage 93 verified ledger. No automatic trade promotion and no production changes.",
  summary,
  evidenceSources: {
    stage102: "50309709241 / stage102-full-dataset-reconciliation",
    stage93: "50286848185 / stage93-final-verified-ledger"
  },
  transactions: results
};
fs.writeFileSync("trade-attribution-stage103-multi-recipient-audit.json", JSON.stringify(output, null, 2));
fs.writeFileSync("trade-attribution-stage103-summary.json", JSON.stringify({ summary, evidenceSources: output.evidenceSources }, null, 2));
console.log("Stage 103 multi-recipient audit", JSON.stringify(summary, null, 2));
if (!summary.allHaveBuyDirectionCandidate || summary.rowsWithOneSecondaryRecipient !== 36 ||
    summary.transactionsPromotedToVerifiedTrades !== 0) throw new Error("Stage 103 cohort invariants failed");
