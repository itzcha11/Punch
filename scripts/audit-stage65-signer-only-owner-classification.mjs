import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage65-signer-only-owner-classification.json";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) throw new Error("Invalid Stage 54 input");
const rows = report.transactions.filter(x => x.classification === "no-oncurve-owner-signer-only");
if (rows.length !== 2857) throw new Error("Expected 2,857 signer-only/no-owner transactions");

const ownerClasses = new Map();
const programCounts = new Map();
const signerRoles = new Map();
const transactionClasses = new Map();
const examples = [];
let noChangedOwners = 0, signerAsChangedOwner = 0, signerAsTransferAuthority = 0;
let anyOwnerCandidate = 0, unclassifiedOwnerOccurrences = 0, totalEdges = 0;
for (const tx of rows) {
  const changed = tx.changedOwners || [];
  const signers = tx.signers || [];
  const authorities = tx.transferAuthorities || [];
  const meta = new Map((tx.programOrPdaCounterparties || []).map(x => [x.address, x]));
  if (!changed.length) noChangedOwners++;
  if ((tx.ownerCandidates || []).length) anyOwnerCandidate++;
  if (changed.some(x => signers.includes(x))) signerAsChangedOwner++;
  if (changed.some(x => authorities.includes(x))) signerAsTransferAuthority++;
  totalEdges += (tx.punchTransfers || []).length;
  const classified = changed.map(address => {
    const p = meta.get(address) || {};
    const kind = p.ownerProgram ? "program-owned"
      : p.accountClass === "off-curve-pda-not-present" || p.accountClass === "system-owned-off-curve-pda" ? "off-curve-pda"
      : "unclassified";
    if (kind === "unclassified") unclassifiedOwnerOccurrences++;
    ownerClasses.set(kind, (ownerClasses.get(kind) || 0) + 1);
    const label = p.programName || p.ownerProgram || p.accountClass || "unknown";
    programCounts.set(label, (programCounts.get(label) || 0) + 1);
    return { address, kind, ownerProgram: p.ownerProgram || null, programName: p.programName || null, accountClass: p.accountClass || null };
  });
  const role = signers.map(s => {
    const e = (tx.participantEvidence || []).find(x => x.wallet === s) || {};
    const label = e.transferAuthority ? "signer-and-transfer-authority" : e.ataWallet ? "signer-and-ata" : "signer-only";
    signerRoles.set(label, (signerRoles.get(label) || 0) + 1);
    return { wallet: s, transferAuthority: !!e.transferAuthority, ataWallet: !!e.ataWallet, sourceOwner: !!e.sourceOwner, destinationOwner: !!e.destinationOwner };
  });
  const classification = !changed.length ? "no-changed-owner-evidence"
    : classified.every(x => x.kind === "program-owned") ? "program-owned-only"
    : classified.every(x => x.kind === "off-curve-pda") ? "off-curve-pda-only"
    : classified.some(x => x.kind === "unclassified") ? "contains-unclassified-owner" : "mixed-program-and-pda";
  transactionClasses.set(classification, (transactionClasses.get(classification) || 0) + 1);
  if (examples.length < 30) examples.push({
    signature: tx.signature, signers: role, changedOwners: classified,
    transferAuthorities: authorities, punchTransfers: tx.punchTransfers || []
  });
}
const output = {
 version: 1, mint: MINT, createdAt: new Date().toISOString(),
 scope: "Full-cohort structural classification of all 2,857 signer-only/no-on-curve-owner transactions. Tests whether transaction signers are changed PUNCH owners, distinguishes program-owned pool/vault accounts and off-curve PDAs, and records transfer-authority overlap. No production writes and no automatic attribution.",
 source: { candidateReport: INPUT },
 summary: {
  targetTransactions: rows.length,
  transactionsByChangedOwnerClass: Object.fromEntries(transactionClasses),
  changedOwnerOccurrencesByClass: Object.fromEntries(ownerClasses),
  changedOwnerOccurrencesByProgram: [...programCounts.entries()].sort((a,b) => b[1]-a[1]),
  signerRoleOccurrences: Object.fromEntries(signerRoles),
  transactionsWithSignerAsChangedOwner: signerAsChangedOwner,
  transactionsWithChangedOwnerAsTransferAuthority: signerAsTransferAuthority,
  transactionsWithAnyOnCurveOwnerCandidate: anyOwnerCandidate,
  transactionsWithNoChangedOwners: noChangedOwners,
  unclassifiedChangedOwnerOccurrences: unclassifiedOwnerOccurrences,
  totalPUNCHTransferEdges: totalEdges,
  conclusion: "A signer with no changed on-curve PUNCH owner is not sufficient evidence of being the PUNCH buyer or seller. Program-owned pool/vault accounts and off-curve PDAs are not human traders; signer and transfer-authority roles must remain separate from token-owner attribution."
 },
 examples
};
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log(JSON.stringify({ summary: output.summary, examples: examples.slice(0, 5) }, null, 2));
if (rows.length !== 2857 || anyOwnerCandidate !== 0 || signerAsChangedOwner !== 0 || unclassifiedOwnerOccurrences !== 0) {
 throw new Error("Unexpected signer-only owner evidence; inspect before drawing conclusions");
}
