import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage59-no-owner-actor-profile.json";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) throw new Error("Invalid Stage 54 input");
const parsed = new Map();
function load(file, batch = false) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  if (d.version !== 1 || d.mint !== MINT || !Array.isArray(d.transactions)) throw new Error("Invalid " + file);
  for (const tx of d.transactions) if (tx.signature && (!parsed.has(tx.signature) || batch)) parsed.set(tx.signature, tx);
}
load("trade-attribution-parsed-diagnostics.json");
const batchFiles = fs.readdirSync(".").filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")).sort();
for (const file of batchFiles) load(file, true);

function family(labels) {
  if (labels.some(x => /ExecuteLimitOrder|PlaceTakeOrder|FulfillOrderViaRouteSwap|CloseOrder/i.test(x))) return "limit-order";
  if (labels.some(x => /SwapByDexRouter|SwapTobV3|SwapTobWithReceiver|SwapTobEnhanced/i.test(x))) return "dex-router";
  if (labels.some(x => /MultiHopJupiter|SharedAccountsRoute|RouteV2|RouteWithTokenLedger/i.test(x))) return "jupiter-route";
  if (labels.some(x => /BuyV3|SellV3|Swap2WithDestination|CreateCoinAndBuy/i.test(x))) return "pumpfun-style";
  if (labels.some(x => /BuyExactQuoteIn|BuyExactSolIn|SellV2|SellExactIn/i.test(x))) return "quote-swap-route";
  if (labels.some(x => /FlashPreSwap|FlashPostSwap|FlashSwapStart|FlashSwapFinish/i.test(x))) return "flash-route";
  return "other";
}
function direction(labels) {
  const buy = labels.some(x => /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x));
  const sell = labels.some(x => /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x));
  return buy && sell ? "mixed" : buy ? "buy-labelled" : sell ? "sell-labelled" : "unlabelled";
}
const targetClasses = new Set([
  "no-oncurve-owner-signer-only",
  "no-oncurve-owner-punch-ata-only",
  "ambiguous-multiple-signers-no-owner"
]);
const cohort = report.transactions.filter(x => targetClasses.has(x.classification));
if (cohort.length !== 5324) throw new Error("Expected 5,324 no-owner transactions; got " + cohort.length);
const counts = {
  cohort: cohort.length, parsed: 0, missingParsed: 0,
  signerOnly: 0, ataOnly: 0, multipleSignerNoOwner: 0,
  signerAuthorityMatches: 0, ataAuthorityMatches: 0,
  signerAuthorityAndDirectionalLabel: 0,
  noActorAuthorityMatch: 0
};
const byClass = {}, byFamily = {}, byDirection = {}, byEvidence = {}, labelCounts = {};
const examples = [];
for (const c of cohort) {
  const tx = parsed.get(c.signature);
  if (!tx) { counts.missingParsed++; continue; }
  counts.parsed++;
  const labels = tx.swapInstructionLabels || [];
  const dir = direction(labels), fam = family(labels);
  const signerCandidates = c.signerCandidates || [];
  const ataCandidates = c.ataCandidates || [];
  const evidence = c.participantEvidence || [];
  const signerAuthority = evidence.filter(x => x.signer && x.transferAuthority);
  const ataAuthority = evidence.filter(x => x.ataWallet && x.transferAuthority);
  const authorityCandidates = evidence.filter(x => x.transferAuthority);
  if (c.classification === "no-oncurve-owner-signer-only") counts.signerOnly++;
  else if (c.classification === "no-oncurve-owner-punch-ata-only") counts.ataOnly++;
  else counts.multipleSignerNoOwner++;
  if (signerAuthority.length) counts.signerAuthorityMatches++;
  if (ataAuthority.length) counts.ataAuthorityMatches++;
  if (authorityCandidates.length) counts.noActorAuthorityMatch++;
  if (signerAuthority.length && (dir === "buy-labelled" || dir === "sell-labelled")) counts.signerAuthorityAndDirectionalLabel++;
  const evidenceKey = [
    signerCandidates.length === 0 ? "no-signer" : signerCandidates.length === 1 ? "one-signer" : "multiple-signers",
    ataCandidates.length === 0 ? "no-ata" : ataCandidates.length === 1 ? "one-ata" : "multiple-ata",
    signerAuthority.length ? "signer-authority" : ataAuthority.length ? "ata-authority" : authorityCandidates.length ? "other-authority" : "no-authority",
    dir
  ].join("|");
  byEvidence[evidenceKey] = (byEvidence[evidenceKey] || 0) + 1;
  byClass[c.classification] = (byClass[c.classification] || 0) + 1;
  byFamily[fam] = (byFamily[fam] || 0) + 1;
  byDirection[dir] = (byDirection[dir] || 0) + 1;
  for (const label of labels) labelCounts[label] = (labelCounts[label] || 0) + 1;
  if (examples.length < 100 && (signerAuthority.length || ataAuthority.length)) examples.push({
    signature: c.signature, classification: c.classification, confidence: c.confidence,
    signerCandidates, ataCandidates, signerAuthority, ataAuthority,
    transferAuthorities: c.transferAuthorities || [], routeFamily: fam,
    directionLabel: dir, labels, programOrPdaCounterparties: c.programOrPdaCounterparties || []
  });
}
const output = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  scope: "full-cohort profile of all 5,324 transactions without a classified on-curve PUNCH owner; tests whether signer or ATA candidates also act as PUNCH transfer authorities and correlates instruction labels; candidate discovery only, not automatic attribution and no production writes",
  source: { candidateReport: INPUT, parsedBase: "trade-attribution-parsed-diagnostics.json", parsedBatchFiles: batchFiles },
  summary: {
    ...counts, byClass, byFamily, byDirection, byEvidence,
    topInstructionLabels: Object.entries(labelCounts).sort((a,b)=>b[1]-a[1]).slice(0,60)
  },
  examples
};
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log("Stage 59 no-owner actor profile:", JSON.stringify(output.summary, null, 2));
console.log("Wrote", OUTPUT);
if (counts.missingParsed !== 0 || counts.parsed !== cohort.length) throw new Error("Stage 59 parsed coverage incomplete");
