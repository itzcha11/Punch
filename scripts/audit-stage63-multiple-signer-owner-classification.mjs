import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const NETWORK = "trade-attribution-stage61-multi-signer-network-profile.json";
const OUTPUT = "trade-attribution-stage63-multiple-signer-owner-classification.json";

const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
const network = JSON.parse(fs.readFileSync(NETWORK, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) throw new Error("Invalid Stage 54 input");
if (network.mint !== MINT || network.summary?.parsedTarget !== 2250) throw new Error("Invalid Stage 61 input");

const target = report.transactions.filter(x => x.classification === "ambiguous-multiple-signers-no-owner");
if (target.length !== 2250) throw new Error("Expected 2,250 multiple-signer/no-owner transactions");

const ownerAddressCounts = new Map();
const ownerProgramCounts = new Map();
const transactionClasses = {};
const exceptions = [];
let noChangedOwners = 0;
let transactionsWithAnyOnCurveOwnerCandidate = 0;
let transactionsWithSignerAsChangedOwner = 0;
let transactionsWithAtaAsChangedOwner = 0;

for (const tx of target) {
  const meta = new Map((tx.programOrPdaCounterparties || []).map(x => [x.address, x]));
  const changed = tx.changedOwners || [];
  if (!changed.length) noChangedOwners++;
  const classified = changed.map(address => {
    const p = meta.get(address) || {};
    const kind = p.ownerProgram
      ? "program-owned"
      : p.accountClass === "off-curve-pda-not-present" || p.accountClass === "system-owned-off-curve-pda"
        ? "off-curve-pda"
        : "unclassified";
    const program = p.programName || p.ownerProgram || p.accountClass || "unknown";
    ownerAddressCounts.set(address, (ownerAddressCounts.get(address) || 0) + 1);
    ownerProgramCounts.set(program, (ownerProgramCounts.get(program) || 0) + 1);
    return { address, kind, ownerProgram: p.ownerProgram || null, programName: p.programName || null, accountClass: p.accountClass || null };
  });
  const signers = tx.signers || [];
  const signerOwnerMatch = changed.some(x => signers.includes(x));
  const ataOwnerMatch = changed.some(x => (tx.ataWallets || []).includes(x));
  if (signerOwnerMatch) transactionsWithSignerAsChangedOwner++;
  if (ataOwnerMatch) transactionsWithAtaAsChangedOwner++;
  if ((tx.ownerCandidates || []).length) transactionsWithAnyOnCurveOwnerCandidate++;
  const kinds = new Set(classified.map(x => x.kind));
  const classification = !changed.length ? "no-changed-owner-evidence"
    : kinds.size === 1 && kinds.has("program-owned") ? "program-owned-only"
    : kinds.size === 1 && kinds.has("off-curve-pda") ? "off-curve-pda-only"
    : kinds.has("unclassified") ? "contains-unclassified-owner"
    : "mixed-program-and-offcurve";
  transactionClasses[classification] = (transactionClasses[classification] || 0) + 1;
  if (classification !== "program-owned-only") {
    exceptions.push({
      signature: tx.signature,
      signers,
      changedOwners: classified,
      ataWallets: tx.ataWallets || [],
      ownerCandidates: tx.ownerCandidates || [],
      transferAuthorities: tx.transferAuthorities || [],
      punchTransfers: tx.punchTransfers || [],
      originalDirection: tx.direction || "unknown",
      originalConfidence: tx.confidence || "unknown"
    });
  }
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Full-cohort structural classification of all 2,250 ambiguous multiple-signer/no-owner transactions. Distinguishes protocol-owned token owners and off-curve PDAs from human wallet owners. No production writes and no automatic attribution.",
  source: { candidateReport: INPUT, signerNetworkReport: NETWORK },
  summary: {
    targetTransactions: target.length,
    transactionsByOwnerClass: transactionClasses,
    changedOwnerAddressCount: ownerAddressCounts.size,
    changedOwnerOccurrencesByProgram: [...ownerProgramCounts.entries()].sort((a,b) => b[1]-a[1]),
    transactionsWithAnyOnCurveOwnerCandidate,
    transactionsWithSignerAsChangedOwner,
    transactionsWithAtaAsChangedOwner,
    transactionsWithNoChangedOwners: noChangedOwners,
    exceptionCount: exceptions.length,
    conclusion: "Program-owned pool/vault accounts and off-curve PDAs are not human buyer/seller wallets. Signers must not be substituted for missing owner evidence."
  },
  mostFrequentChangedOwnerAddresses: [...ownerAddressCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,40),
  exceptions
};

fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log(JSON.stringify({ summary: output.summary, exceptions }, null, 2));
if (target.length !== 2250 || transactionsWithAnyOnCurveOwnerCandidate !== 0) {
  throw new Error("Unexpected owner evidence in multiple-signer cohort; review before proceeding");
}
