import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage61-multi-signer-network-profile.json";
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

const target = report.transactions.filter(x => x.classification === "ambiguous-multiple-signers-no-owner");
if (target.length !== 2250) throw new Error("Expected 2,250 multiple-signer/no-owner transactions; got " + target.length);
const targetSigs = new Set(target.map(x => x.signature));
const fullBySigner = new Map();
const targetBySigner = new Map();
const ownerWalletTxs = new Map();
const targetTxByProgram = {};
const targetTxByLabel = {};
const targetTxBySignerCount = {};
const coSignerPairs = new Map();
const targetFindings = [];
let parsedTarget = 0, missingTarget = 0, targetSignerAuthorityTxs = 0;
let targetSignersWithOwnerHistory = 0, targetSignersWithHighConfidenceHistory = 0;
const highConfidence = report.transactions.filter(x => x.confidence === "high" && x.suggestedWallet);
for (const c of report.transactions) {
  for (const wallet of c.ownerCandidates || []) {
    const v = ownerWalletTxs.get(wallet) || { ownerTransactions: 0, highConfidenceTransactions: 0, signatures: [] };
    v.ownerTransactions++;
    if (c.confidence === "high" && c.suggestedWallet === wallet) v.highConfidenceTransactions++;
    if (v.signatures.length < 5) v.signatures.push(c.signature);
    ownerWalletTxs.set(wallet, v);
  }
}
for (const tx of parsed.values()) {
  const signers = [...new Set(tx.signers || [])];
  for (const signer of signers) {
    const v = fullBySigner.get(signer) || { allParsedTransactions: 0, targetTransactions: 0, ownerHistory: 0, highConfidenceOwnerHistory: 0 };
    v.allParsedTransactions++;
    if (targetSigs.has(tx.signature)) v.targetTransactions++;
    fullBySigner.set(signer, v);
  }
}
const topLabels = new Map();
for (const c of target) {
  const tx = parsed.get(c.signature);
  if (!tx) { missingTarget++; continue; }
  parsedTarget++;
  const signers = [...new Set(tx.signers || c.signers || [])];
  const labels = tx.swapInstructionLabels || [];
  const programIds = [...new Set(tx.programIds || tx.topLevelProgramIds || [])];
  const authoritySet = new Set(c.transferAuthorities || []);
  const signerAuthorities = signers.filter(x => authoritySet.has(x));
  if (signerAuthorities.length) targetSignerAuthorityTxs++;
  targetTxBySignerCount[signers.length] = (targetTxBySignerCount[signers.length] || 0) + 1;
  for (const label of labels) topLabels.set(label, (topLabels.get(label) || 0) + 1);
  for (const p of programIds) targetTxByProgram[p] = (targetTxByProgram[p] || 0) + 1;
  for (const s of signers) {
    const v = targetBySigner.get(s) || { transactions: 0, signerAuthorityTransactions: 0, ownerHistoryTransactions: 0, highConfidenceOwnerHistoryTransactions: 0, examples: [] };
    v.transactions++;
    if (authoritySet.has(s)) v.signerAuthorityTransactions++;
    const history = ownerWalletTxs.get(s);
    if (history) {
      v.ownerHistoryTransactions += history.ownerTransactions;
      v.highConfidenceOwnerHistoryTransactions += history.highConfidenceTransactions;
    }
    if (v.examples.length < 5) v.examples.push(c.signature);
    targetBySigner.set(s, v);
  }
  for (let i = 0; i < signers.length; i++) for (let j = i + 1; j < signers.length; j++) {
    const pair = [signers[i], signers[j]].sort().join("|");
    coSignerPairs.set(pair, (coSignerPairs.get(pair) || 0) + 1);
  }
  targetFindings.push({
    signature: c.signature, signerCount: signers.length, signers,
    signerAuthorities, transferAuthorityCount: authoritySet.size,
    ataWallets: c.ataWallets || [], labels, programIds,
    directionLabel: labels.some(x => /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x)) &&
      labels.some(x => /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x)) ? "mixed" :
      labels.some(x => /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x)) ? "buy-labelled" :
      labels.some(x => /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x)) ? "sell-labelled" : "unlabelled",
    signerOwnerHistory: signers.filter(s => ownerWalletTxs.has(s)).map(s => ({ wallet: s, ...ownerWalletTxs.get(s) }))
  });
}
for (const v of targetBySigner.values()) {
  if (v.ownerHistoryTransactions) targetSignersWithOwnerHistory++;
  if (v.highConfidenceOwnerHistoryTransactions) targetSignersWithHighConfidenceHistory++;
}
const rankedSigners = [...targetBySigner.entries()].map(([wallet, v]) => ({ wallet, ...v })).sort((a,b) => b.transactions-a.transactions);
const output = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  scope: "Full 2,250-transaction ambiguous multiple-signer/no-owner cohort; cross-references signer reuse against the full 12,832 transaction set and known PUNCH owner history, co-signer recurrence, authority overlap, instruction labels and program IDs. This is association evidence only: signer identity or reuse does not establish trader ownership. No production writes.",
  source: { candidateReport: INPUT, parsedBase: "trade-attribution-parsed-diagnostics.json", parsedBatchFiles: batchFiles, fullCandidateTransactions: report.transactions.length },
  summary: {
    targetTransactions: target.length, parsedTarget, missingTarget,
    uniqueSigners: targetBySigner.size, signerAuthorityTransactions: targetSignerAuthorityTxs,
    uniqueSignersWithAnyOwnerHistory: targetSignersWithOwnerHistory,
    uniqueSignersWithHighConfidenceOwnerHistory: targetSignersWithHighConfidenceHistory,
    transactionsBySignerCount: targetTxBySignerCount,
    mostCommonProgramIds: Object.entries(targetTxByProgram).sort((a,b)=>b[1]-a[1]).slice(0,40),
    mostCommonInstructionLabels: [...topLabels.entries()].sort((a,b)=>b[1]-a[1]).slice(0,60),
    recurringCoSignerPairs: [...coSignerPairs.entries()].map(([pair, transactions]) => ({ signers: pair.split("|"), transactions })).sort((a,b)=>b.transactions-a.transactions).slice(0,100)
  },
  topSigners: rankedSigners.slice(0,300),
  transactions: targetFindings
};
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log(JSON.stringify({ summary: output.summary, topSigners: output.topSigners.slice(0,40) }, null, 2));
if (missingTarget !== 0 || parsedTarget !== target.length) throw new Error("Stage 61 parsed coverage incomplete");
