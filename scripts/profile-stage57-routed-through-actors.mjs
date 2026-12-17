import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage57-routed-through-actor-profile.json";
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
const cohort = report.transactions.filter(x => x.classification === "single-owner-routed-through-no-net-delta");
if (cohort.length !== 6350) throw new Error("Expected 6,350 routed-through records; got " + cohort.length);
const counts = {
  cohort: cohort.length, parsed: 0, missingParsed: 0,
  uniqueOwner: 0, ownerSigner: 0, ownerTransferAuthority: 0,
  ownerBothSignerAndAuthority: 0, ownerNeitherSignerNorAuthority: 0,
  buyLabelled: 0, sellLabelled: 0, mixedLabelled: 0, unlabelled: 0,
  bothActorEvidenceAndDirectionalLabel: 0
};
const byFamily = {}, byDirection = {}, byEvidenceAndDirection = {}, labelCounts = {};
const examples = [];
for (const c of cohort) {
  const tx = parsed.get(c.signature);
  if (!tx) { counts.missingParsed++; continue; }
  counts.parsed++;
  const labels = tx.swapInstructionLabels || [];
  const dir = direction(labels), fam = family(labels);
  const wallet = c.ownerCandidates?.length === 1 ? c.ownerCandidates[0] : null;
  const p = (c.participantEvidence || []).find(x => x.wallet === wallet);
  const signer = !!p?.signer, authority = !!p?.transferAuthority;
  if (wallet) counts.uniqueOwner++;
  if (signer) counts.ownerSigner++;
  if (authority) counts.ownerTransferAuthority++;
  if (signer && authority) counts.ownerBothSignerAndAuthority++;
  if (!signer && !authority) counts.ownerNeitherSignerNorAuthority++;
  if (dir === "buy-labelled") counts.buyLabelled++;
  else if (dir === "sell-labelled") counts.sellLabelled++;
  else if (dir === "mixed") counts.mixedLabelled++;
  else counts.unlabelled++;
  if (signer && authority && (dir === "buy-labelled" || dir === "sell-labelled")) counts.bothActorEvidenceAndDirectionalLabel++;

  byFamily[fam] = (byFamily[fam] || 0) + 1;
  byDirection[dir] = (byDirection[dir] || 0) + 1;
  const evidenceKey = [signer ? "signer" : "not-signer", authority ? "transfer-authority" : "not-authority", dir].join("|");
  byEvidenceAndDirection[evidenceKey] = (byEvidenceAndDirection[evidenceKey] || 0) + 1;
  for (const label of labels) labelCounts[label] = (labelCounts[label] || 0) + 1;
  if (examples.length < 100 && signer && authority) examples.push({
    signature: c.signature, wallet, directionLabel: dir, routeFamily: fam, labels,
    participantEvidence: p, priorDirection: c.direction
  });
}
const output = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  scope: "full-cohort descriptive profile of all 6,350 Stage 54 single-owner routed-through/no-net-PUNCH-delta transactions; correlates existing signer and transfer-authority evidence with parsed swap instruction labels; not an automatic attribution decision and no production writes",
  source: { candidateReport: INPUT, parsedBase: "trade-attribution-parsed-diagnostics.json", parsedBatchFiles: batchFiles },
  summary: { ...counts, byFamily, byDirection, byEvidenceAndDirection, topInstructionLabels: Object.entries(labelCounts).sort((a,b)=>b[1]-a[1]).slice(0,60) },
  examples
};
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log("Stage 57 routed-through actor profile:", JSON.stringify(output.summary, null, 2));
console.log("Wrote", OUTPUT);
if (counts.missingParsed !== 0 || counts.parsed !== cohort.length) throw new Error("Stage 57 parsed coverage incomplete");
