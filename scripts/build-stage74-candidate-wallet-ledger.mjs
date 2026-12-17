import fs from "node:fs";

const INPUT = "trade-attribution-row-level-dataset.json";
const OUTPUT = "trade-attribution-stage74-wallet-ledger.json";
const STAGE69 = "trade-attribution-stage69-program-scoped-swap-audit.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const data = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (data.version !== 2 || data.mint !== MINT || data.summary?.totalTransactions !== 12832) {
  throw new Error("Stage 74 requires the complete, expected 12,832-row dataset");
}
const stage69 = JSON.parse(fs.readFileSync(STAGE69, "utf8"));
if (stage69.mint !== MINT || stage69.rows?.length !== 1122) throw new Error("Stage 69 instruction audit incomplete");
const stage69BySignature = new Map(stage69.rows.map(x => [x.signature, x]));
const rows = data.rows.filter(x => x.attributionStatus === "high-confidence-buyer-or-seller-candidate");
if (rows.length !== data.summary.highConfidenceCandidateTransactions) throw new Error("Candidate count mismatch");
const seen = new Set();
const wallets = new Map();
let buys = 0, sells = 0, buyRaw = 0n, sellRaw = 0n;
let pumpSwapInstructionRows = 0, routedOtherDexRows = 0;
const instructionNames = new Map();
for (const row of rows) {
  if (!row.signature || seen.has(row.signature)) throw new Error("Missing or duplicate candidate signature");
  seen.add(row.signature);
  const evidence = stage69BySignature.get(row.signature);
  if (!evidence) throw new Error("Missing program-scoped instruction evidence " + row.signature);
  const pumpInstructions = evidence.pumpSwapInstructions || [];
  const otherInstructions = (evidence.otherProgramSwapLabels || []).filter(i => !/^Flash(?:Pre|Post)Swap$/i.test(i.name || ""));
  if (pumpInstructions.length) pumpSwapInstructionRows++;
  else if (otherInstructions.length) routedOtherDexRows++;
  else throw new Error("Candidate lacks explicit DEX swap instruction " + row.signature);
  for (const ix of [...pumpInstructions, ...otherInstructions]) {
    const name = ix.name || "unknown";
    instructionNames.set(name, (instructionNames.get(name) || 0) + 1);
  }
  if (row.directionCandidate === "buy") {
    if (row.buyerParticipants?.length !== 1 || row.sellerParticipants?.length) throw new Error("Invalid buy candidate " + row.signature);
    const p = row.buyerParticipants[0];
    const raw = BigInt(p.amountRaw);
    buys++; buyRaw += raw;
    const w = wallets.get(p.wallet) || { wallet: p.wallet, buys: 0, sells: 0, boughtRaw: 0n, soldRaw: 0n, signatures: [] };
    w.buys++; w.boughtRaw += raw; w.signatures.push(row.signature); wallets.set(p.wallet, w);
  } else if (row.directionCandidate === "sell") {
    if (row.sellerParticipants?.length !== 1 || row.buyerParticipants?.length) throw new Error("Invalid sell candidate " + row.signature);
    const p = row.sellerParticipants[0];
    const raw = BigInt(p.amountRaw);
    sells++; sellRaw += raw;
    const w = wallets.get(p.wallet) || { wallet: p.wallet, buys: 0, sells: 0, boughtRaw: 0n, soldRaw: 0n, signatures: [] };
    w.sells++; w.soldRaw += raw; w.signatures.push(row.signature); wallets.set(p.wallet, w);
  } else throw new Error("Unexpected candidate direction " + row.directionCandidate);
}
const fmt = n => (Number(n) / 1e6);
const ranked = [...wallets.values()].map(w => ({
  wallet: w.wallet, buys: w.buys, sells: w.sells,
  boughtTokens: fmt(w.boughtRaw), soldTokens: fmt(w.soldRaw),
  netTokens: fmt(w.boughtRaw - w.soldRaw),
  signatures: w.signatures
})).sort((a,b) => (b.boughtTokens+b.soldTokens) - (a.boughtTokens+a.soldTokens));
const output = {
  version: 1, mint: MINT, generatedAt: new Date().toISOString(),
  scope: "Candidate-only wallet ledger for the complete unresolved dataset. Not merged into production holdings.",
  validation: { inputRows: data.rows.length, candidateRows: rows.length, uniqueCandidateSignatures: seen.size, candidateWallets: ranked.length, candidatesWithExplicitDexInstruction: pumpSwapInstructionRows + routedOtherDexRows },
  summary: { buys, sells, buyTokens: fmt(buyRaw), sellTokens: fmt(sellRaw), candidateWallets: ranked.length, pumpSwapInstructionRows, routedOtherDexRows, instructionNames: Object.fromEntries([...instructionNames.entries()].sort((a,b)=>b[1]-a[1])) },
  wallets: ranked
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log(JSON.stringify({ output: OUTPUT, ...output.validation, ...output.summary }, null, 2));
