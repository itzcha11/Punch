import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-transfer-authority-profile.json";
const diagnostics = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (diagnostics.version !== 1 || diagnostics.mint !== MINT || !Array.isArray(diagnostics.transactions)) {
  throw new Error("Parsed diagnostics input mismatch");
}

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
let txWithAuthorityOutsideSignerSet = 0;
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
        info.wallet) {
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
  if ([...txAuthorities].some(x => !signers.has(x))) txWithAuthorityOutsideSignerSet++;
  if ([...ataWallets].some(wallet => !signers.has(wallet) && signers.size > 0)) txWithAtaPayerWalletSplit++;

  if (txAuthorities.size || txTransferOwners.size) {
    transactionFindings.push({
      signature: tx.signature,
      category: tx.category,
      reason: tx.reason,
      signers: [...signers],
      transferAuthorities: [...txAuthorities],
      changedOwners: [...deltaOwners],
      ataWallets: [...ataWallets],
      transferOwners: [...txTransferOwners],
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
  scope: "selected parsed diagnostic sample only; not a full unresolved-swap census",
  source: {
    diagnosticTransactions: diagnostics.source?.transactions,
    unresolvedSwaps: diagnostics.source?.unresolved,
    selected: diagnostics.selected,
    found: diagnostics.found,
    missing: diagnostics.missing,
    inspected,
    punchTransfers,
    transferChecked,
    transferInferredFromPunchAccounts
  },
  summary: {
    uniqueTransferAuthorities: rankedAuthorities.length,
    uniqueAuthorityOwnerEdges: rankedEdges.length,
    ataPayerWalletRelationships: rankedSponsors.length,
    transactionsWithTransferAuthority: txWithTransferAuthority,
    transactionsWithSignerAuthority: txWithSignerAuthority,
    transactionsWithChangedOwnerAuthority: txWithOwnerAuthority,
    transactionsWithAuthorityOutsideSignerSet: txWithAuthorityOutsideSignerSet,
    transactionsWithAtaWalletNotInSignerSet: txWithAtaPayerWalletSplit,
    transferPrograms: Object.fromEntries([...programCounts].sort((a, b) => b[1] - a[1])),
    instructionTypes: Object.fromEntries([...instructionTypes].sort((a, b) => b[1] - a[1]))
  },
  topAuthorities: rankedAuthorities.slice(0, 250),
  topAuthorityOwnerEdges: rankedEdges.slice(0, 500),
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
