import fs from "node:fs";

const dataset = JSON.parse(fs.readFileSync("trade-attribution-row-level-dataset.json", "utf8"));
const stage93 = JSON.parse(fs.readFileSync("input/stage93/trade-attribution-stage93-final-verified-ledger.json", "utf8"));
const stage97 = JSON.parse(fs.readFileSync("input/stage97/trade-attribution-stage97-consolidated-evidence.json", "utf8"));
const stage101 = JSON.parse(fs.readFileSync("input/stage101/trade-attribution-stage101-route-classification.json", "utf8"));

const expected = 12832;
if (dataset.rows?.length !== expected || dataset.summary?.totalTransactions !== expected) throw new Error("Expected full 12,832-row dataset");
if (stage93.summary?.confirmedUniqueTransactions !== 831 || stage93.trades?.length !== 831) throw new Error("Stage 93 ledger does not match 831 verified trades");
if (stage97.summary?.routedFlowConfirmedTransactions !== 6327 || stage97.routedFlowTransactions?.length !== 6327) throw new Error("Stage 97 routed-flow evidence incomplete");
if (stage101.summary?.transactions !== 23 || stage101.transactions?.length !== 23 || stage101.summary?.unbalancedExternalFlow !== 0) throw new Error("Stage 101 partial-flow classification incomplete");

const datasetBySig = new Map(dataset.rows.map(r => [r.signature, r]));
if (datasetBySig.size !== expected) throw new Error("Duplicate signatures in source dataset");
const groups = {
  verifiedTrade: new Set(stage93.trades.map(x => x.signature)),
  confirmedRoutedFlow: new Set(stage97.routedFlowTransactions.map(x => x.signature)),
  reconciledPassThrough: new Set(stage101.transactions.map(x => x.signature))
};
const seen = new Set();
for (const [name, set] of Object.entries(groups)) {
  for (const sig of set) {
    if (!datasetBySig.has(sig)) throw new Error(name + " signature missing from 12,832-row dataset: " + sig);
    if (seen.has(sig)) throw new Error("Cross-evidence signature overlap: " + sig);
    seen.add(sig);
  }
}
if (groups.verifiedTrade.size !== 831 || groups.confirmedRoutedFlow.size !== 6327 || groups.reconciledPassThrough.size !== 23) throw new Error("Unexpected evidence group counts");

const classified = [];
for (const [status, set] of Object.entries(groups)) for (const signature of set) classified.push({ signature, status });
const covered = new Set(classified.map(x => x.signature));
const remaining = dataset.rows.filter(r => !covered.has(r.signature));
const countBy = (rows, field) => Object.fromEntries([...new Set(rows.map(r => r[field] ?? "missing"))].sort().map(k => [k, rows.filter(r => (r[field] ?? "missing") === k).length]));
const remainingByClass = countBy(remaining, "sourceClassification");
const remainingByStatus = countBy(remaining, "attributionStatus");
const remainingByDirection = countBy(remaining, "directionCandidate");
const summary = {
  sourceTransactions: dataset.rows.length,
  verifiedTrades: groups.verifiedTrade.size,
  confirmedRoutedFlowTransactions: groups.confirmedRoutedFlow.size,
  reconciledPassThroughTransactions: groups.reconciledPassThrough.size,
  uniqueEvidenceCovered: covered.size,
  crossEvidenceOverlaps: 0,
  signaturesMissingFromSource: 0,
  remainingUnclassified: remaining.length,
  coveragePercent: Number((covered.size / expected * 100).toFixed(2)),
  remainingPercent: Number((remaining.length / expected * 100).toFixed(2)),
  remainingBySourceClassification: remainingByClass,
  remainingByAttributionStatus: remainingByStatus,
  remainingByDirectionCandidate: remainingByDirection,
  productionChanges: 0
};
if (summary.uniqueEvidenceCovered !== 7181 || summary.remainingUnclassified !== 5651) throw new Error("Unexpected full-dataset reconciliation: " + JSON.stringify(summary));
const output = {
  version: 1,
  mint: dataset.mint,
  generatedAt: new Date().toISOString(),
  scope: "Investigation-only signature-level reconciliation of all 12,832 source transactions against Stage 93 verified trades, Stage 97 fresh-RPC routed-flow evidence, and Stage 101 balanced pass-through classification. No production changes.",
  summary,
  evidenceSources: {
    stage93: "50286848185 / stage93-final-verified-ledger",
    stage97: "50300899827 / stage97-consolidated-evidence",
    stage101: "50309140750 / stage101-route-classification"
  },
  remainingRows: remaining
};
fs.writeFileSync("trade-attribution-stage102-full-dataset-reconciliation.json", JSON.stringify(output));
fs.writeFileSync("trade-attribution-stage102-summary.json", JSON.stringify({ summary, evidenceSources: output.evidenceSources }, null, 2));
console.log("Stage 102 full-dataset reconciliation", JSON.stringify(summary, null, 2));
