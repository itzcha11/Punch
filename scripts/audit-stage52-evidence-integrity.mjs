import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED = "trade-attribution-unresolved.json";
const BASE = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-stage52-evidence-integrity-audit.json";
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

function totals(rows) {
  const owners = new Map(), accountRows = new Map(), ownerAccounts = new Map();
  let rowsWithoutAccount = 0, rowsWithoutOwner = 0;
  for (const row of rows || []) {
    if (!row.owner) { rowsWithoutOwner++; continue; }
    const amount = BigInt(row.amount ?? row.uiTokenAmount?.amount ?? "0");
    owners.set(row.owner, (owners.get(row.owner) || 0n) + amount);
    if (!row.account) { rowsWithoutAccount++; continue; }
    if (!accountRows.has(row.account)) accountRows.set(row.account, []);
    accountRows.get(row.account).push({ owner: row.owner, amount: amount.toString() });
    if (!ownerAccounts.has(row.owner)) ownerAccounts.set(row.owner, new Set());
    ownerAccounts.get(row.owner).add(row.account);
  }
  const repeatedAccounts = [...accountRows].filter(([, rows]) => rows.length > 1);
  const conflictingRepeatedAccounts = repeatedAccounts.filter(([, rows]) =>
    new Set(rows.map(x => JSON.stringify(x))).size > 1);
  return { owners, accountRows, ownerAccounts, repeatedAccounts, conflictingRepeatedAccounts,
    rowsWithoutAccount, rowsWithoutOwner };
}
function ownerDeltas(tx) {
  const pre = totals(tx.prePunchBalances), post = totals(tx.postPunchBalances);
  const owners = new Set([...pre.owners.keys(), ...post.owners.keys()]);
  const deltas = [...owners].map(owner => ({
    owner,
    deltaRaw: ((post.owners.get(owner) || 0n) - (pre.owners.get(owner) || 0n)).toString()
  })).filter(x => x.deltaRaw !== "0").sort((a,b) => a.owner.localeCompare(b.owner));
  return { pre, post, deltas };
}
function normalize(rows) {
  return (rows || []).map(x => ({ owner: x.owner, deltaRaw: BigInt(x.deltaRaw).toString() }))
    .filter(x => x.deltaRaw !== "0").sort((a,b) => a.owner.localeCompare(b.owner));
}
function allInstructions(tx) {
  const rows = [];
  (tx.instructions || []).forEach((ix, outerIndex) => rows.push({ ix, outerIndex, innerIndex: null }));
  for (const group of tx.innerInstructions || [])
    (group.instructions || []).forEach((ix, innerIndex) => rows.push({ ix, outerIndex: group.index, innerIndex }));
  return rows;
}

const summary = {
  expected: (manifest.unresolved || []).length, parsedUnique: parsed.size, inspected: 0,
  missingParsed: 0, missingBalanceSnapshots: 0,
  storedOwnerDeltaMismatches: 0, mismatchWithActualRepeatedAccountRows: 0,
  transactionsWithRepeatedAccountRows: 0, repeatedAccountKeys: 0,
  conflictingRepeatedAccountKeys: 0, ownersWithMultipleDistinctAccounts: 0,
  transactionsWithOwnersHavingMultipleAccounts: 0,
  tokenProgramTransferInstructions: 0, explicitMintPunchTransfers: 0,
  inferredPunchTransfersBothEndpointsKnown: 0, oneEndpointKnownPunchCandidates: 0,
  transferInstructionsWithNoPunchEndpointEvidence: 0, explicitOtherMintTransfers: 0,
  nonTokenTransferInstructionsExcluded: 0, punchAccountInitializations: 0,
  transactionsWithInitializationEvidence: 0
};
const programCounts = {}, mismatchExamples = [], duplicateExamples = [], transferExamples = [];
for (const item of manifest.unresolved || []) {
  const found = parsed.get(item.signature);
  if (!found) { summary.missingParsed++; continue; }
  const tx = found.tx;
  if (!Array.isArray(tx.prePunchBalances) || !Array.isArray(tx.postPunchBalances)) {
    summary.missingBalanceSnapshots++; continue;
  }
  summary.inspected++;
  const { pre, post, deltas } = ownerDeltas(tx);
  const stored = normalize(tx.ownerDeltas);
  const mismatch = JSON.stringify(stored) !== JSON.stringify(deltas);
  if (mismatch) {
    summary.storedOwnerDeltaMismatches++;
    if (pre.repeatedAccounts.length || post.repeatedAccounts.length)
      summary.mismatchWithActualRepeatedAccountRows++;
    if (mismatchExamples.length < 100) mismatchExamples.push({
      signature: item.signature, sourceFile: found.file, storedOwnerDeltas: stored,
      recomputedOwnerDeltas: deltas,
      preRepeatedAccountKeys: pre.repeatedAccounts.map(([account, rows]) => ({ account, rows })),
      postRepeatedAccountKeys: post.repeatedAccounts.map(([account, rows]) => ({ account, rows }))
    });
  }
  const repeated = [...pre.repeatedAccounts, ...post.repeatedAccounts];
  if (repeated.length) {
    summary.transactionsWithRepeatedAccountRows++;
    summary.repeatedAccountKeys += repeated.length;
    summary.conflictingRepeatedAccountKeys += [...pre.conflictingRepeatedAccounts, ...post.conflictingRepeatedAccounts].length;
    if (duplicateExamples.length < 100) duplicateExamples.push({
      signature: item.signature, pre: pre.repeatedAccounts, post: post.repeatedAccounts
    });
  }
  const multiOwners = new Set([
    ...[...pre.ownerAccounts].filter(([, accounts]) => accounts.size > 1).map(([owner]) => owner),
    ...[...post.ownerAccounts].filter(([, accounts]) => accounts.size > 1).map(([owner]) => owner)
  ]);
  if (multiOwners.size) {
    summary.transactionsWithOwnersHavingMultipleAccounts++;
    summary.ownersWithMultipleDistinctAccounts += multiOwners.size;
  }

  const punchAccounts = new Set([...pre.accountRows.keys(), ...post.accountRows.keys()]);
  const initializedAccounts = new Set();
  const rows = allInstructions(tx);
  for (const row of rows) {
    const ix = row.ix, info = ix.parsed?.info || {}, type = ix.parsed?.type || "";
    if (/^(initializeAccount|initializeAccount2|initializeAccount3)$/i.test(type) &&
        info.mint === MINT && info.account) initializedAccounts.add(info.account);
    if (ix.program === "spl-associated-token-account" &&
        /^(create|createIdempotent)$/i.test(type) && info.mint === MINT && info.account)
      initializedAccounts.add(info.account);
  }
  for (const account of initializedAccounts) punchAccounts.add(account);
  if (initializedAccounts.size) {
    summary.transactionsWithInitializationEvidence++;
    summary.punchAccountInitializations += initializedAccounts.size;
  }
  for (const row of rows) {
    const ix = row.ix, info = ix.parsed?.info || {}, type = ix.parsed?.type || "";
    if (!["transfer", "transferChecked"].includes(type)) continue;
    if (!TOKEN_PROGRAMS.has(ix.programId || "")) {
      summary.nonTokenTransferInstructionsExcluded++;
      continue;
    }
    summary.tokenProgramTransferInstructions++;
    programCounts[ix.programId] = (programCounts[ix.programId] || 0) + 1;
    const mint = info.mint || null;
    const source = info.source || null, destination = info.destination || null;
    const sourcePunch = !!source && punchAccounts.has(source);
    const destinationPunch = !!destination && punchAccounts.has(destination);
    let classification;
    if (mint && mint !== MINT) {
      summary.explicitOtherMintTransfers++;
      classification = "explicit-other-mint";
    } else if (mint === MINT) {
      summary.explicitMintPunchTransfers++;
      classification = "explicit-punch-mint";
    } else if (sourcePunch && destinationPunch) {
      summary.inferredPunchTransfersBothEndpointsKnown++;
      classification = "inferred-punch-both-endpoints";
    } else if (sourcePunch || destinationPunch) {
      summary.oneEndpointKnownPunchCandidates++;
      classification = "one-punch-endpoint-only";
    } else {
      summary.transferInstructionsWithNoPunchEndpointEvidence++;
      classification = "no-punch-endpoint-evidence";
    }
    if (transferExamples.length < 80 && classification !== "explicit-punch-mint")
      transferExamples.push({
        signature: item.signature, outerIndex: row.outerIndex, innerIndex: row.innerIndex,
        programId: ix.programId, type, mint, source, sourcePunch, destination,
        destinationPunch, amountRaw: String(info.tokenAmount?.amount ?? info.amount ?? ""),
        classification
      });
  }
}
summary.coverageComplete = summary.missingParsed === 0 &&
  summary.missingBalanceSnapshots === 0 && summary.inspected === summary.expected;
const report = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  method: "Stage 52 independently separates repeated records for the same token-account address from legitimate multiple token accounts belonging to one owner. It recomputes owner deltas, and classifies parsed token transfer instructions by explicit mint or known PUNCH token-account endpoints. Unresolved endpoints remain candidates, never assumed PUNCH transfers.",
  sources: { unresolved: UNRESOLVED, base: BASE, batchFiles },
  summary, transferCountsByProgramId: programCounts,
  ownerDeltaMismatchExamples: mismatchExamples,
  repeatedAccountExamples: duplicateExamples,
  nonExplicitPunchTransferExamples: transferExamples
};
fs.writeFileSync(OUTPUT, JSON.stringify(report));
console.log("Stage 52 evidence-integrity audit:", JSON.stringify(summary));
console.log("Transfer counts by token program:", JSON.stringify(programCounts));
console.log("Wrote", OUTPUT);
if (!summary.coverageComplete) throw new Error("Stage 52 coverage incomplete");
