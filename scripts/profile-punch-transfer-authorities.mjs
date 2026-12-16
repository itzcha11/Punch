import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-parsed-diagnostics.json";
const UNRESOLVED_INPUT = "trade-attribution-unresolved.json";
const OUTPUT = "trade-attribution-transfer-authority-profile.json";
const unresolvedCapture = JSON.parse(fs.readFileSync(UNRESOLVED_INPUT, "utf8"));
if (unresolvedCapture.version !== 1 || unresolvedCapture.mint !== MINT || !Array.isArray(unresolvedCapture.unresolved)) {
  throw new Error("Unresolved capture input mismatch");
}
const parsedBySignature = new Map();
const batchFiles = fs.readdirSync(".")
  .filter(name => /^trade-attribution-parsed-batch-\d+\.json$/.test(name))
  .sort();
for (const file of batchFiles) {
  const batch = JSON.parse(fs.readFileSync(file, "utf8"));
  if (batch.version !== 1 || batch.mint !== MINT || !Array.isArray(batch.transactions)) {
    throw new Error(`Parsed batch input mismatch: ${file}`);
  }
  for (const tx of batch.transactions) {
    if (tx.signature && !tx.error && !parsedBySignature.has(tx.signature)) parsedBySignature.set(tx.signature, tx);
  }
}
const sample = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (sample.version !== 1 || sample.mint !== MINT || !Array.isArray(sample.transactions)) {
  throw new Error("Parsed diagnostic sample input mismatch");
}
for (const tx of sample.transactions) {
  if (tx.signature && !tx.error && !parsedBySignature.has(tx.signature)) parsedBySignature.set(tx.signature, tx);
}
const unresolvedSignatures = new Set(unresolvedCapture.unresolved.map(x => x.signature).filter(Boolean));
const parsedSignatures = new Set([...parsedBySignature.keys()].filter(x => unresolvedSignatures.has(x)));
const missingSignatures = [...unresolvedSignatures].filter(x => !parsedSignatures.has(x));
const diagnostics = {
  version: 1,
  mint: MINT,
  source: {
    transactions: sample.source?.transactions,
    unresolved: unresolvedSignatures.size,
    batchFiles: batchFiles.length,
    batchTransactions: batchFiles.reduce((n, file) => n + JSON.parse(fs.readFileSync(file, "utf8")).transactions.filter(x => x.signature && !x.error).length, 0),
    sampleTransactions: sample.transactions.length
  },
  selected: parsedSignatures.size,
  found: parsedSignatures.size,
  missing: missingSignatures.length,
  transactions: [...parsedBySignature.values()].filter(x => unresolvedSignatures.has(x.signature))
};

const owners = new Map();
const edges = new Map();
const sponsorPairs = new Map();
const instructionTypes = new Map();
const programCounts = new Map();
const transactionFindings = [];
const get = (map, key, create) => {
  if (!map.has(key)) map.set(key, create());
  return map.get(key);
};
const bump = (map, key, amount = 1) => map.set(key, (map.get(key) || 0) + amount);
let inspected = 0;
let punchTransfers = 0;
let transferChecked = 0;
let transferInferredFromPunchAccounts = 0;
let txWithTransferAuthority = 0;
let txWithSignerAuthority = 0;
let txWithOwnerAuthority = 0;
let txWithAnyNonSignerAuthority = 0;
let txWithAllAuthoritiesOutsideSignerSet = 0;
let txWithAtaPayerWalletSplit = 0;

for (const tx of diagnostics.transactions) {
  if (!tx.signature) continue;
  inspected++;
  const signers = new Set(tx.signers || []);
  const deltaOwners = new Set((tx.ownerDeltas || []).map(x => x.owner));
  const balances = [...(tx.prePunchBalances || []), ...(tx.postPunchBalances || [])];
  const ownerByTokenAccount = new Map(balances.map(x => [x.account, x.owner]));
  const instructions = [
    ...(tx.instructions || []),
    ...(tx.innerInstructions || []).flatMap(group => group.instructions || [])
  ];

  const ataWallets = new Set();
  for (const ix of instructions) {
    const info = ix.parsed?.info || {};
    if (ix.program === "spl-associated-token-account" &&
        ["create", "createIdempotent"].includes(ix.parsed?.type) &&
        info.mint === MINT && info.wallet) {
      ataWallets.add(info.wallet);
      if (info.source && info.source !== info.wallet) {
        const pair = get(sponsorPairs, `${info.source}|${info.wallet}`, () => ({
          payer: info.source, ataWallet: info.wallet, creations: 0, signatures: []
        }));
        pair.creations++;
        if (pair.signatures.length < 5 && !pair.signatures.includes(tx.signature)) pair.signatures.push(tx.signature);
      }
    }
    if (ix.parsed?.type) bump(instructionTypes, ix.parsed.type);
  }

  const txAuthorities = new Set();
  const txTransferOwners = new Set();
  const txTransferEdges = [];
  for (const ix of instructions) {
    const type = ix.parsed?.type;
    if (type !== "transferChecked" && type !== "transfer") continue;
    const info = ix.parsed?.info || {};
    const sourceOwner = ownerByTokenAccount.get(info.source) || null;
    const destinationOwner = ownerByTokenAccount.get(info.destination) || null;
    const isPunchTransfer = type === "transferChecked"
      ? info.mint === MINT
      : Boolean(sourceOwner || destinationOwner);
    if (!isPunchTransfer) continue;

    punchTransfers++;
    if (type === "transferChecked") transferChecked++;
    else transferInferredFromPunchAccounts++;
    bump(programCounts, ix.program || "unknown");

    const authority = info.authority || info.owner || info.multisigAuthority || null;
    if (!authority) continue;
    txAuthorities.add(authority);
    txTransferEdges.push({
      authority, sourceOwner, destinationOwner,
      source: info.source || null, destination: info.destination || null,
      type, amountRaw: info.tokenAmount?.amount || (info.amount != null ? String(info.amount) : null)
    });
    if (sourceOwner) txTransferOwners.add(sourceOwner);
    if (destinationOwner) txTransferOwners.add(destinationOwner);

    const item = get(owners, authority, () => ({
      authority,
      transfers: 0,
      transactions: 0,
      signerTransactions: 0,
      nonSignerTransactions: 0,
      changedOwnerTransactions: 0,
      sourceOwnerTransactions: 0,
      destinationOwnerTransactions: 0,
      ataWalletTransactions: 0,
      sourceOwners: {},
      destinationOwners: {},
      examples: []
    }));
    item.transfers++;
    if (signers.has(authority)) item.signerTransactions++;
    else item.nonSignerTransactions++;
    if (deltaOwners.has(authority)) item.changedOwnerTransactions++;
    if (sourceOwner === authority) item.sourceOwnerTransactions++;
    if (destinationOwner === authority) item.destinationOwnerTransactions++;
    if (ataWallets.has(authority)) item.ataWalletTransactions++;
    if (sourceOwner) item.sourceOwners[sourceOwner] = (item.sourceOwners[sourceOwner] || 0) + 1;
    if (destinationOwner) item.destinationOwners[destinationOwner] = (item.destinationOwners[destinationOwner] || 0) + 1;
    if (item.examples.length < 5 && !item.examples.includes(tx.signature)) item.examples.push(tx.signature);

    const edgeKey = [authority, sourceOwner || "unknown", destinationOwner || "unknown"].join("|");
    const edge = get(edges, edgeKey, () => ({
      authority, sourceOwner, destinationOwner, transfers: 0, signatures: []
    }));
    edge.transfers++;
    if (edge.signatures.length < 5 && !edge.signatures.includes(tx.signature)) edge.signatures.push(tx.signature);
  }

  for (const authority of txAuthorities) {
    const item = owners.get(authority);
    item.transactions++;
  }
  if (txAuthorities.size) txWithTransferAuthority++;
  if ([...txAuthorities].some(x => signers.has(x))) txWithSignerAuthority++;
  if ([...txAuthorities].some(x => deltaOwners.has(x))) txWithOwnerAuthority++;
  if ([...txAuthorities].some(x => !signers.has(x))) txWithAnyNonSignerAuthority++;
  if (txAuthorities.size && [...txAuthorities].every(x => !signers.has(x))) txWithAllAuthoritiesOutsideSignerSet++;
  if ([...ataWallets].some(wallet => !signers.has(wallet) && signers.size > 0)) txWithAtaPayerWalletSplit++;

  if (txAuthorities.size || txTransferOwners.size) {
    transactionFindings.push({
      signature: tx.signature,
      category: tx.category,
      reason: tx.reason,
      signers: [...signers],
      transferAuthorities: [...txAuthorities],
      changedOwners: [...deltaOwners],
      ownerDeltas: tx.ownerDeltas || [],
      ataWallets: [...ataWallets],
      transferOwners: [...txTransferOwners],
      punchTransfers: txTransferEdges,
      authorityMatchesSigner: [...txAuthorities].some(x => signers.has(x)),
      authorityMatchesChangedOwner: [...txAuthorities].some(x => deltaOwners.has(x))
    });
  }
}

for (const item of owners.values()) {
  item.sourceOwners = Object.entries(item.sourceOwners).sort((a, b) => b[1] - a[1]).slice(0, 20)
    .map(([owner, transfers]) => ({ owner, transfers }));
  item.destinationOwners = Object.entries(item.destinationOwners).sort((a, b) => b[1] - a[1]).slice(0, 20)
    .map(([owner, transfers]) => ({ owner, transfers }));
}
const rankedAuthorities = [...owners.values()].sort((a, b) => b.transfers - a.transfers);
const rankedEdges = [...edges.values()].sort((a, b) => b.transfers - a.transfers);
const rankedSponsors = [...sponsorPairs.values()].sort((a, b) => b.creations - a.creations);
const report = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "all available parsed batches plus stratified sample; ATA wallet evidence is restricted to associated token accounts created for the PUNCH mint; coverage is measured against unresolved capture",
  source: {
    diagnosticTransactions: diagnostics.source?.transactions,
    unresolvedSwaps: diagnostics.source?.unresolved,
    selected: diagnostics.selected,
    found: diagnostics.found,
    missing: diagnostics.missing,
    inspected,
    punchTransfers,
    transferChecked,
    transferInferredFromPunchAccounts,
    parsedBatchFiles: diagnostics.source?.batchFiles,
    batchTransactions: diagnostics.source?.batchTransactions,
    stratifiedSampleTransactions: diagnostics.source?.sampleTransactions,
    unresolvedSignatures: unresolvedSignatures.size,
    parsedUnresolvedSignatures: parsedSignatures.size,
    missingUnresolvedSignatures: missingSignatures.length,
    missingSignatureExamples: missingSignatures.slice(0, 50)
  },
  summary: {
    uniqueTransferAuthorities: rankedAuthorities.length,
    uniqueAuthorityOwnerEdges: rankedEdges.length,
    ataPayerWalletRelationships: rankedSponsors.length,
    transactionsWithTransferAuthority: txWithTransferAuthority,
    transactionsWithSignerAuthority: txWithSignerAuthority,
    transactionsWithChangedOwnerAuthority: txWithOwnerAuthority,
    transactionsWithAnyNonSignerAuthority: txWithAnyNonSignerAuthority,
    transactionsWithAllAuthoritiesOutsideSignerSet: txWithAllAuthoritiesOutsideSignerSet,
    transactionsWithAtaWalletNotInSignerSet: txWithAtaPayerWalletSplit,
    transferPrograms: Object.fromEntries([...programCounts].sort((a, b) => b[1] - a[1])),
    instructionTypes: Object.fromEntries([...instructionTypes].sort((a, b) => b[1] - a[1]))
  },
  topAuthorities: rankedAuthorities.slice(0, 250),
  allAuthorities: rankedAuthorities,
  topAuthorityOwnerEdges: rankedEdges.slice(0, 500),
  allAuthorityOwnerEdges: rankedEdges,
  topAtaPayerWalletRelationships: rankedSponsors.slice(0, 250),
  transactionFindings
};
fs.writeFileSync(OUTPUT, JSON.stringify(report));
console.log(JSON.stringify({
  source: report.source,
  summary: report.summary,
  topAuthorities: rankedAuthorities.slice(0, 15).map(x => ({
    authority: x.authority,
    transfers: x.transfers,
    transactions: x.transactions,
    signerTransactions: x.signerTransactions,
    nonSignerTransactions: x.nonSignerTransactions,
    changedOwnerTransactions: x.changedOwnerTransactions,
    sourceOwnerTransactions: x.sourceOwnerTransactions,
    ataWalletTransactions: x.ataWalletTransactions
  }))
}, null, 2));
