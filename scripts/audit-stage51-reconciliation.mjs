import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED = "trade-attribution-unresolved.json";
const BASE = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-stage51-reconciliation-audit.json";
const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
]);

const manifest = JSON.parse(fs.readFileSync(UNRESOLVED, "utf8"));
const base = JSON.parse(fs.readFileSync(BASE, "utf8"));
if (manifest.version !== 1 || base.version !== 1 || manifest.mint !== MINT || base.mint !== MINT)
  throw new Error("Input version or mint mismatch");

const parsed = new Map();
function load(file, batch = false) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.version !== 1 || data.mint !== MINT || !Array.isArray(data.transactions))
    throw new Error("Invalid parsed evidence: " + file);
  for (const tx of data.transactions)
    if (tx.signature && (!parsed.has(tx.signature) || batch)) parsed.set(tx.signature, { tx, file });
}
load(BASE);
const batchFiles = fs.readdirSync(".")
  .filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")).sort();
for (const file of batchFiles) load(file, true);

function ownerTotals(rows) {
  const owners = new Map(), accounts = new Map();
  for (const row of rows || []) {
    if (!row.owner) continue;
    const amount = BigInt(row.amount ?? row.uiTokenAmount?.amount ?? "0");
    owners.set(row.owner, (owners.get(row.owner) || 0n) + amount);
    if (row.account) accounts.set(row.account, { owner: row.owner, amount });
  }
  return { owners, accounts };
}
function ownerDeltas(tx) {
  const pre = ownerTotals(tx.prePunchBalances);
  const post = ownerTotals(tx.postPunchBalances);
  const owners = new Set([...pre.owners.keys(), ...post.owners.keys()]);
  return [...owners].map(owner => ({
    owner,
    deltaRaw: ((post.owners.get(owner) || 0n) - (pre.owners.get(owner) || 0n)).toString()
  })).filter(x => x.deltaRaw !== "0").sort((a,b) => a.owner.localeCompare(b.owner));
}
function normalize(rows) {
  return (rows || []).map(x => ({ owner: x.owner, deltaRaw: BigInt(x.deltaRaw).toString() }))
    .filter(x => x.deltaRaw !== "0").sort((a,b) => a.owner.localeCompare(b.owner));
}
function instructionRows(tx) {
  const rows = [];
  (tx.instructions || []).forEach((ix, outerIndex) => rows.push({ ix, outerIndex, innerIndex: null }));
  for (const group of tx.innerInstructions || [])
    (group.instructions || []).forEach((ix, innerIndex) => rows.push({ ix, outerIndex: group.index, innerIndex }));
  return rows;
}

const summary = {
  expected: (manifest.unresolved || []).length, parsedUnique: parsed.size, inspected: 0,
  missingParsed: 0, missingBalanceSnapshots: 0, ownerDeltaMismatches: 0,
  ownerDeltaMismatchesWithAccountDuplicates: 0, duplicateOwnerAccountRows: 0,
  mismatchesWithNonZeroAggregateDelta: 0, mismatchesWithChangedOwnerSet: 0,
  tokenProgramTransferEdges: 0, nonTokenParsedTransferInstructionsExcluded: 0,
  tokenTransferEdgesWithUnknownSourceOwner: 0, tokenTransferEdgesWithUnknownDestinationOwner: 0,
  tokenTransferEdgesWithBothOwnersKnown: 0, tokenTransferEdgesWithNoOwnerKnown: 0,
  transactionsWithTokenTransfers: 0, transactionsWithUnresolvedTokenEndpoints: 0
};
const programCounts = {}, mismatchExamples = [], endpointExamples = [];
for (const item of manifest.unresolved || []) {
  const found = parsed.get(item.signature);
  if (!found) { summary.missingParsed++; continue; }
  const tx = found.tx;
  if (!Array.isArray(tx.prePunchBalances) || !Array.isArray(tx.postPunchBalances)) {
    summary.missingBalanceSnapshots++; continue;
  }
  summary.inspected++;
  const computed = ownerDeltas(tx);
  const stored = normalize(tx.ownerDeltas);
  const pre = ownerTotals(tx.prePunchBalances), post = ownerTotals(tx.postPunchBalances);
  const duplicateOwners = new Set();
  for (const side of [tx.prePunchBalances, tx.postPunchBalances]) {
    const counts = new Map();
    for (const row of side || []) if (row.owner) counts.set(row.owner, (counts.get(row.owner) || 0) + 1);
    for (const [owner, count] of counts) if (count > 1) duplicateOwners.add(owner);
  }
  summary.duplicateOwnerAccountRows += duplicateOwners.size;
  const aggregateDelta = computed.reduce((n,x) => n + BigInt(x.deltaRaw), 0n);
  const storedMap = new Map(stored.map(x => [x.owner,x.deltaRaw]));
  const computedMap = new Map(computed.map(x => [x.owner,x.deltaRaw]));
  const ownerSetChanged = JSON.stringify([...storedMap.keys()].sort()) !== JSON.stringify([...computedMap.keys()].sort());
  const mismatch = JSON.stringify(stored) !== JSON.stringify(computed);
  if (mismatch) {
    summary.ownerDeltaMismatches++;
    if (duplicateOwners.size) summary.ownerDeltaMismatchesWithAccountDuplicates++;
    if (aggregateDelta !== 0n) summary.mismatchesWithNonZeroAggregateDelta++;
    if (ownerSetChanged) summary.mismatchesWithChangedOwnerSet++;
    if (mismatchExamples.length < 250) mismatchExamples.push({
      signature: item.signature, sourceFile: found.file,
      storedOwnerDeltas: stored, recomputedOwnerDeltas: computed,
      aggregateRecomputedDeltaRaw: aggregateDelta.toString(),
      duplicateOwners: [...duplicateOwners],
      ownerSetChanged
    });
  }

  const accountOwners = new Map();
  for (const [account, row] of [...pre.accounts, ...post.accounts]) accountOwners.set(account, row.owner);
  const rows = instructionRows(tx);
  let txTokenEdges = 0, txUnknownEndpoints = 0;
  for (const row of rows) {
    const ix = row.ix, info = ix.parsed?.info || {}, type = ix.parsed?.type || "";
    if (!["transfer","transferChecked"].includes(type)) continue;
    const programId = ix.programId || null;
    if (!TOKEN_PROGRAMS.has(programId)) {
      summary.nonTokenParsedTransferInstructionsExcluded++;
      continue;
    }
    const mint = info.mint || null;
    if (mint && mint !== MINT) continue;
    const source = info.source || null, destination = info.destination || null;
    if (!source || !destination) continue;
    const sourceOwner = accountOwners.get(source) || null;
    const destinationOwner = accountOwners.get(destination) || null;
    txTokenEdges++; summary.tokenProgramTransferEdges++;
    programCounts[programId] = (programCounts[programId] || 0) + 1;
    if (!sourceOwner) { summary.tokenTransferEdgesWithUnknownSourceOwner++; txUnknownEndpoints++; }
    if (!destinationOwner) { summary.tokenTransferEdgesWithUnknownDestinationOwner++; txUnknownEndpoints++; }
    if (sourceOwner && destinationOwner) summary.tokenTransferEdgesWithBothOwnersKnown++;
    if (!sourceOwner && !destinationOwner) summary.tokenTransferEdgesWithNoOwnerKnown++;
    if (txUnknownEndpoints && endpointExamples.length < 30) endpointExamples.push({
      signature: item.signature, outerIndex: row.outerIndex, innerIndex: row.innerIndex,
      programId, source, sourceOwner, destination, destinationOwner,
      amountRaw: String(info.tokenAmount?.amount ?? info.amount ?? "0")
    });
  }
  if (txTokenEdges) summary.transactionsWithTokenTransfers++;
  if (txUnknownEndpoints) summary.transactionsWithUnresolvedTokenEndpoints++;
}
summary.coverageComplete = summary.missingParsed === 0 &&
  summary.missingBalanceSnapshots === 0 && summary.inspected === summary.expected;
const report = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  method: "Independently recompute exact owner-level PUNCH deltas from pre/post token-account balances; compare with stored deltas; separately count only parsed SPL Token and Token-2022 transfer instructions. System-program transfers are explicitly excluded.",
  sources: { unresolved: UNRESOLVED, base: BASE, batchFiles },
  summary, transferCountsByProgramId: programCounts,
  ownerDeltaMismatchExamples: mismatchExamples,
  unresolvedTokenEndpointExamples: endpointExamples
};
fs.writeFileSync(OUTPUT, JSON.stringify(report));
console.log("Stage 51 reconciliation audit:", JSON.stringify(summary));
console.log("Transfer counts by token program:", JSON.stringify(programCounts));
console.log("Wrote", OUTPUT);
if (!summary.coverageComplete) throw new Error("Stage 51 coverage incomplete");

