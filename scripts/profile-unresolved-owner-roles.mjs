import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const unresolved = JSON.parse(fs.readFileSync("trade-attribution-unresolved.json", "utf8"));
if (unresolved.version !== 1 || unresolved.mint !== MINT || !Array.isArray(unresolved.unresolved)) {
  throw new Error("Unresolved input version or mint mismatch");
}

const batches = fs.readdirSync(".")
  .filter(name => /^trade-attribution-parsed-batch-\\d+\\.json$/.test(name))
  .sort();
if (!batches.length) throw new Error("No parsed evidence batches found");

const txBySignature = new Map();
for (const file of batches) {
  const batch = JSON.parse(fs.readFileSync(file, "utf8"));
  if (batch.version !== 1 || batch.mint !== MINT || !Array.isArray(batch.transactions)) {
    throw new Error("Invalid parsed batch: " + file);
  }
  for (const tx of batch.transactions) {
    if (!tx.signature) continue;
    const previous = txBySignature.get(tx.signature);
    if (previous && JSON.stringify(previous) !== JSON.stringify(tx)) {
      throw new Error("Conflicting parsed evidence for " + tx.signature);
    }
    txBySignature.set(tx.signature, tx);
  }
}

const ownerStats = new Map();
const authorityStats = new Map();
const transferEdges = new Map();
const ownerPairs = new Map();
const labelStats = new Map();
const examples = [];
const unresolvedSignatures = new Set(unresolved.unresolved.map(x => x.signature).filter(Boolean));
let inspected = 0;
let parsedExpected = 0;
let missing = 0;
let noOwnerDelta = 0;

function getStats(map, key, create) {
  if (!key) return null;
  if (!map.has(key)) map.set(key, create());
  return map.get(key);
}

for (const signature of unresolvedSignatures) {
  const tx = txBySignature.get(signature);
  if (!tx) { missing++; continue; }
  parsedExpected++;
  if (tx.error) continue;
  inspected++;
  const signers = new Set(tx.signers || []);
  const ataWallets = new Set();
  for (const ix of [...(tx.instructions || []), ...(tx.innerInstructions || []).flatMap(g => g.instructions || [])]) {
    if (ix.program === "spl-associated-token-account" &&
        /^(create|createIdempotent)$/.test(ix.parsed?.type || "") && ix.parsed?.info?.wallet) {
      ataWallets.add(ix.parsed.info.wallet);
    }
  }

  const deltas = (tx.ownerDeltas || []).filter(x => BigInt(x.deltaRaw) !== 0n);
  if (!deltas.length) noOwnerDelta++;
  for (const d of deltas) {
    const s = getStats(ownerStats, d.owner, () => ({
      owner: d.owner, transactions: 0, positive: 0, negative: 0,
      signerOverlap: 0, ataOverlap: 0, labels: {}, examples: []
    }));
    s.transactions++;
    if (BigInt(d.deltaRaw) > 0n) s.positive++; else s.negative++;
    if (signers.has(d.owner)) s.signerOverlap++;
    if (ataWallets.has(d.owner)) s.ataOverlap++;
    for (const label of tx.swapInstructionLabels || []) s.labels[label] = (s.labels[label] || 0) + 1;
    if (s.examples.length < 3) s.examples.push(signature);
  }

  for (const ix of [...(tx.instructions || []), ...(tx.innerInstructions || []).flatMap(g => g.instructions || [])]) {
    const info = ix.parsed?.info || {};
    if (ix.program === "spl-token" && ["transfer", "transferChecked"].includes(ix.parsed?.type || "") &&
        info.mint === MINT) {
      const authority = info.authority || null;
      const sourceOwner = (tx.prePunchBalances || []).concat(tx.postPunchBalances || [])
        .find(x => x.account === info.source)?.owner || null;
      const destinationOwner = (tx.prePunchBalances || []).concat(tx.postPunchBalances || [])
        .find(x => x.account === info.destination)?.owner || null;
      const a = getStats(authorityStats, authority, () => ({
        authority, transfers: 0, signerOverlap: 0, ataOverlap: 0, sourceOwners: {}, destinationOwners: {}
      }));
      if (a) {
        a.transfers++;
        if (signers.has(authority)) a.signerOverlap++;
        if (ataWallets.has(authority)) a.ataOverlap++;
        if (sourceOwner) a.sourceOwners[sourceOwner] = (a.sourceOwners[sourceOwner] || 0) + 1;
        if (destinationOwner) a.destinationOwners[destinationOwner] = (a.destinationOwners[destinationOwner] || 0) + 1;
      }
      if (sourceOwner && destinationOwner) {
        const edgeKey = sourceOwner + "->" + destinationOwner;
        const edge = getStats(transferEdges, edgeKey, () => ({
          sourceOwner, destinationOwner, transfers: 0, signatures: new Set(), labels: {}
        }));
        edge.transfers++;
        edge.signatures.add(signature);
        for (const label of tx.swapInstructionLabels || []) edge.labels[label] = (edge.labels[label] || 0) + 1;
      }
    }
  }

  const owners = deltas.map(x => x.owner).sort();
  if (owners.length >= 2) {
    const pairKey = owners.join("|");
    const pair = getStats(ownerPairs, pairKey, () => ({ owners, transactions: 0, positiveOwner: {}, negativeOwner: {}, examples: [] }));
    pair.transactions++;
    for (const d of deltas) {
      const bucket = BigInt(d.deltaRaw) > 0n ? pair.positiveOwner : pair.negativeOwner;
      bucket[d.owner] = (bucket[d.owner] || 0) + 1;
    }
    if (pair.examples.length < 5) pair.examples.push(signature);
  }
  for (const label of tx.swapInstructionLabels || []) labelStats.set(label, (labelStats.get(label) || 0) + 1);
  if (examples.length < 40) examples.push({
    signature, labels: tx.swapInstructionLabels || [], signers: [...signers],
    ataWallets: [...ataWallets], ownerDeltas: deltas,
    punchTransfers: (tx.punchTransfers || []).slice(0, 8)
  });
}

const owners = [...ownerStats.values()].sort((a,b) => b.transactions - a.transactions);
const authorities = [...authorityStats.values()].sort((a,b) => b.transfers - a.transfers);
const edges = [...transferEdges.values()].map(x => ({ ...x, signatures: x.signatures.size }))
  .sort((a,b) => b.signatures - a.signatures || b.transfers - a.transfers);
const pairs = [...ownerPairs.values()].sort((a,b) => b.transactions - a.transactions);
const report = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  source: {
    unresolved: unresolvedSignatures.size, parsedExpected, missingEvidence: missing,
    inspected, noOwnerDelta, batchFiles: batches, uniqueParsedSignatures: txBySignature.size
  },
  summary: {
    uniqueChangedOwners: owners.length,
    uniqueTransferAuthorities: authorities.length,
    uniqueTransferEdges: edges.length,
    uniqueOwnerPairs: pairs.length,
    labels: Object.fromEntries([...labelStats].sort((a,b) => b[1]-a[1]))
  },
  topChangedOwners: owners.slice(0, 250),
  topTransferAuthorities: authorities.slice(0, 150),
  topTransferEdges: edges.slice(0, 250),
  topOwnerPairs: pairs.slice(0, 250),
  representativeTransactions: examples
};
fs.writeFileSync("trade-attribution-owner-role-profile.json", JSON.stringify(report));
console.log("Owner-role profile:", JSON.stringify({
  source: report.source, summary: report.summary,
  topChangedOwners: owners.slice(0, 15).map(x => ({ owner: x.owner, transactions: x.transactions, positive: x.positive, negative: x.negative })),
  topTransferAuthorities: authorities.slice(0, 15).map(x => ({ authority: x.authority, transfers: x.transfers }))
}));
