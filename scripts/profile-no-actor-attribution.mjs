import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const unresolved = JSON.parse(fs.readFileSync("trade-attribution-unresolved.json", "utf8"));
const evaluation = JSON.parse(fs.readFileSync("trade-attribution-rule-evaluation.json", "utf8"));
if (unresolved.mint !== MINT || evaluation.mint !== MINT || evaluation.version !== 2) {
  throw new Error("Input mint/version mismatch");
}
const noActor = new Map(evaluation.evaluations
  .filter(x => x.candidateCount === 0)
  .map(x => [x.signature, x]));
const parsed = new Map();
const files = fs.readdirSync(".")
  .filter(name => name.startsWith("trade-attribution-parsed-batch-") && name.endsWith(".json"))
  .sort();
for (const file of files) {
  const batch = JSON.parse(fs.readFileSync(file, "utf8"));
  if (batch.mint !== MINT || !Array.isArray(batch.transactions)) throw new Error("Invalid batch: " + file);
  for (const tx of batch.transactions) if (tx.signature && noActor.has(tx.signature)) parsed.set(tx.signature, tx);
}
function allInstructions(tx) {
  return [...(tx.instructions || []), ...(tx.innerInstructions || []).flatMap(g => g.instructions || [])];
}
const byProgram = new Map();
const byAuthority = new Map();
const samples = [];
for (const [signature, ev] of noActor) {
  const tx = parsed.get(signature);
  if (!tx) continue;
  const keys = tx.accountKeys || [];
  const top = (tx.instructions || []).map(ix => ({
    programId: ix.programId || (Number.isInteger(ix.programIdIndex) ? keys[ix.programIdIndex]?.pubkey : null),
    accounts: (ix.accounts || []).map(a => typeof a === "number" ? keys[a]?.pubkey || null : a),
    data: ix.data || null
  }));
  const firstSwap = top.find(ix => ix.programId && ix.programId !== "11111111111111111111111111111111");
  const topProgram = firstSwap?.programId || "unknown";
  const transfers = ev.punchTransfers || [];
  const authorities = [...new Set(transfers.map(t => t.authority).filter(Boolean))];
  const ownerDeltas = ev.ownerDeltas || [];
  const changed = ownerDeltas.filter(x => BigInt(x.deltaRaw) !== 0n);
  const signers = new Set(ev.signers || []);
  const ata = new Set(ev.ataWallets || []);
  const rec = byProgram.get(topProgram) || { count: 0, labels: {}, authorityPatterns: {}, signerCount: 0, ataCount: 0, deltaOwners: {}, examples: [] };
  rec.count++;
  for (const label of ev.instructionLabels || []) rec.labels[label] = (rec.labels[label] || 0) + 1;
  const pattern = authorities.map(a => signers.has(a) ? "signer-authority" : ata.has(a) ? "ata-authority" : "external-authority").join("|") || "no-transfer-authority";
  rec.authorityPatterns[pattern] = (rec.authorityPatterns[pattern] || 0) + 1;
  if (signers.size) rec.signerCount++;
  if (ata.size) rec.ataCount++;
  for (const d of changed) rec.deltaOwners[d.owner] = (rec.deltaOwners[d.owner] || 0) + 1;
  if (rec.examples.length < 5) rec.examples.push({
    signature, labels: ev.instructionLabels, signers: ev.signers, ataWallets: ev.ataWallets,
    topInstruction: top[0] || null, topProgram, punchTransfers: transfers, ownerDeltas: changed
  });
  byProgram.set(topProgram, rec);
  for (const authority of authorities) {
    const a = byAuthority.get(authority) || { count: 0, signers: 0, ata: 0, programs: {} };
    a.count++;
    if (signers.has(authority)) a.signers++;
    if (ata.has(authority)) a.ata++;
    a.programs[topProgram] = (a.programs[topProgram] || 0) + 1;
    byAuthority.set(authority, a);
  }
  if (samples.length < 30) samples.push({ signature, topProgram, labels: ev.instructionLabels, signers: ev.signers, ataWallets: ev.ataWallets, transfers, ownerDeltas: changed });
}
const ranked = [...byProgram].map(([programId, v]) => ({ programId, ...v }))
  .sort((a,b) => b.count-a.count);
const report = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  source: { unresolved: unresolved.unresolved.length, evaluated: evaluation.evaluations.length, noActor: noActor.size, parsedNoActor: [...noActor.keys()].filter(s => parsed.has(s)).length, batchFiles: files },
  counts: evaluation.counts,
  byProgram: ranked,
  authorities: [...byAuthority].map(([authority, v]) => ({ authority, ...v })).sort((a,b) => b.count-a.count).slice(0,100),
  representativeSamples: samples
};
fs.writeFileSync("trade-attribution-no-actor-profile.json", JSON.stringify(report));
console.log("No-actor profile:", JSON.stringify({
  noActor: noActor.size, parsed: report.source.parsedNoActor,
  topPrograms: ranked.slice(0,20).map(x => ({ programId: x.programId, count: x.count, patterns: x.authorityPatterns })),
  authorities: report.authorities.slice(0,20)
}));
