import fs from "node:fs";

const read = path => JSON.parse(fs.readFileSync(path, "utf8"));
const stage93 = read("input/stage93/trade-attribution-stage93-final-verified-ledger.json");
const stage95 = read("input/stage95/trade-attribution-stage95-fresh-rpc-validation.json");
const stage96 = read("input/stage96/trade-attribution-stage96-targeted-retry.json");
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";

if (stage93.mint !== MINT || stage95.mint !== MINT || stage96.mint !== MINT) throw new Error("Mint mismatch");
if (stage93.summary.confirmedUniqueTransactions !== 831) throw new Error("Stage 93 baseline mismatch");
if (stage95.summary.candidates !== 6327 || stage95.summary.errors !== 10 || stage95.summary.successfulTransactions !== 6317) throw new Error("Stage 95 counts mismatch");
if (stage96.summary.candidates !== 10 || stage96.summary.errors !== 0 || stage96.summary.successfulTransactions !== 10) throw new Error("Stage 96 retry counts mismatch");

const retries = new Map(stage96.transactions.map(x => [x.signature, x]));
if (retries.size !== 10) throw new Error("Stage 96 retry signatures are not unique");
const unresolved = stage95.transactions.filter(x => x.error);
if (unresolved.length !== 10 || unresolved.some(x => !retries.has(x.signature))) throw new Error("Stage 96 does not resolve every Stage 95 error");
if (stage96.transactions.some(x => !unresolved.some(y => y.signature === x.signature))) throw new Error("Stage 96 contains an unexpected signature");

const routed = stage95.transactions.filter(x => x.success).concat(stage96.transactions);
if (routed.length !== 6327 || routed.some(x => !x.success || !x.confirmedByFreshHeliusRpc || !x.signer || !x.walletTransferAuthority || !x.allLegsVerified || x.expectedLegs !== x.verifiedLegs)) throw new Error("Routed-flow evidence validation failed");
const routedSigs = new Set(routed.map(x => x.signature));
if (routedSigs.size !== 6327) throw new Error("Duplicate routed-flow signatures");
const baselineSigs = new Set(stage93.trades.map(x => x.signature));
if (routed.some(x => baselineSigs.has(x.signature))) throw new Error("Routed-flow set overlaps Stage 93 ledger");

const routedWallets = new Set(routed.map(x => x.wallet));
const baselineWallets = new Set(stage93.trades.map(x => x.wallet));
const combinedWallets = new Set([...routedWallets, ...baselineWallets]);
const report = {
  version: 1,
  mint: MINT,
  scope: "Investigation-only consolidation of the Stage 93 verified trade ledger and Stage 95/96 fresh-RPC routed-flow validation. Routed round-trip flows are reported separately and are not re-labelled as additional buys or sells.",
  summary: {
    originalTransactionSet: 12832,
    stage93VerifiedTradeTransactions: stage93.summary.confirmedUniqueTransactions,
    stage93Buys: stage93.summary.buys,
    stage93Sells: stage93.summary.sells,
    stage93UniqueWallets: baselineWallets.size,
    routedFlowCandidates: 6327,
    stage95FreshRpcSuccesses: 6317,
    stage96TargetedRetrySuccesses: 10,
    routedFlowConfirmedTransactions: routed.length,
    routedFlowUniqueWallets: routedWallets.size,
    routedFlowVerifiedLegs: routed.reduce((n, x) => n + x.verifiedLegs, 0),
    routedFlowBuyTokens: Number((stage95.summary.buyTokens + stage96.summary.buyTokens).toFixed(6)),
    routedFlowSellTokens: Number((stage95.summary.sellTokens + stage96.summary.sellTokens).toFixed(6)),
    stage93AndRoutedUniqueSignatures: baselineSigs.size + routedSigs.size,
    stage93AndRoutedSignatureOverlap: 0,
    combinedUniqueWalletsAcrossBothEvidenceSets: combinedWallets.size,
    unresolvedRoutedFlowTransactions: 0,
    productionChanges: 0
  },
  provenance: {
    stage93RunId: 50286848185,
    stage95RunId: 50291554882,
    stage96RunId: 50300435848,
    validation: "Every routed-flow signature has a successful fresh Helius getTransaction result, matching signer and transfer authority, and all expected PUNCH legs verified."
  },
  stage93Summary: stage93.summary,
  routedFlowTransactions: routed
};
fs.writeFileSync("trade-attribution-stage97-consolidated-evidence.json", JSON.stringify(report, null, 2));
console.log("Stage 97 consolidated evidence", JSON.stringify(report.summary, null, 2));
