import fs from "node:fs";

const stage80 = JSON.parse(fs.readFileSync("input/stage80.json", "utf8"));
const stage81 = JSON.parse(fs.readFileSync("input/stage81.json", "utf8"));
const bySig = new Map(stage80.results.map(x => [x.signature, x]));
const PUNCH = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const TARGETS = new Set([
  "58PMEdUAwvLytNNwCbzrYyhLoh3jpsNV4fW9dT9ibuRc",
  "BN111AnCthcdPVNJ6jkir9TDaS7xqXT8EhetAmYpNqFt",
  "AveaiuA1emN71q9mS2QQ9BEWNAAHmp8sHSvwLFHQjufM",
  "T1TANpTeScyeqVzzgNViGDNrkQ6qHz9KrSBS4aNXvGT"
]);

function decode58(s) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const ch of s) {
    const digit = alphabet.indexOf(ch);
    if (digit < 0) throw new Error("invalid base58");
    n = n * 58n + BigInt(digit);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

const transactions = [];
const errors = [];
for (const row of stage81.results) {
  const matches = (row.touchedInstructions || []).filter(ix => TARGETS.has(ix.programId));
  if (!matches.length) continue;
  const evidence = bySig.get(row.signature);
  if (!evidence) {
    errors.push({ signature: row.signature, reason: "missing Stage 80 evidence" });
    continue;
  }
  const instructions = matches.map(ix => {
    let bytes;
    try { bytes = decode58(ix.data || ""); }
    catch { bytes = Buffer.alloc(0); }
    const accounts = ix.accounts || [];
    const ataIndexes = [];
    for (const ata of row.recipientTokenAccounts || []) {
      accounts.forEach((account, index) => { if (account === ata) ataIndexes.push(index); });
    }
    return {
      programId: ix.programId,
      accountCount: accounts.length,
      discriminatorHex: bytes.subarray(0, 8).toString("hex"),
      dataLength: bytes.length,
      walletIndexes: accounts.flatMap((a, i) => a === row.wallet ? [i] : []),
      punchMintIndexes: accounts.flatMap((a, i) => a === PUNCH ? [i] : []),
      recipientAtaIndexes: ataIndexes,
      dataHex: bytes.toString("hex")
    };
  });
  const punchDelta = BigInt(evidence.punchDeltaRaw || "0");
  transactions.push({
    signature: row.signature,
    wallet: row.wallet,
    feePayer: evidence.feePayer || row.feePayer,
    transferAuthority: evidence.transferAuthority || null,
    punchDeltaRaw: evidence.punchDeltaRaw || "0",
    candidatePunchAmountRaw: evidence.candidatePunchAmountRaw || null,
    positivePunchDelta: punchDelta > 0n,
    exactPunchAmount: evidence.exactPunchAmount === true,
    successfulTransaction: !evidence.transactionError,
    allProgramInstructions: instructions
  });
}

const programIds = [...TARGETS];
const summary = {
  targetPrograms: programIds.length,
  candidateTransactions: transactions.length,
  uniqueRecipientWallets: new Set(transactions.map(x => x.wallet)).size,
  successfulTransactions: transactions.filter(x => x.successfulTransaction).length,
  positivePunchDeltas: transactions.filter(x => x.positivePunchDelta).length,
  exactPunchAmountMatches: transactions.filter(x => x.exactPunchAmount).length,
  allEvidenceConditionsMatch: transactions.filter(x => x.successfulTransaction && x.positivePunchDelta && x.exactPunchAmount).length,
  perProgram: Object.fromEntries(programIds.map(programId => {
    const txs = transactions.filter(tx => tx.allProgramInstructions.some(ix => ix.programId === programId));
    const instructions = txs.flatMap(tx => tx.allProgramInstructions.filter(ix => ix.programId === programId));
    const countAt = key => instructions.reduce((n, ix) => n + (ix[key].length ? 1 : 0), 0);
    return [programId, {
      transactions: txs.length,
      discriminators: instructions.reduce((a, ix) => (a[ix.discriminatorHex] = (a[ix.discriminatorHex] || 0) + 1, a), {}),
      walletPresent: countAt("walletIndexes"),
      punchMintPresent: countAt("punchMintIndexes"),
      recipientAtaPresent: countAt("recipientAtaIndexes"),
      allEvidenceConditionsMatch: txs.filter(tx => tx.successfulTransaction && tx.positivePunchDelta && tx.exactPunchAmount).length
    }];
  })),
  productionChanges: 0
};

fs.writeFileSync("trade-attribution-stage85-other-program-audit.json", JSON.stringify({
  version: 1,
  scope: "Investigation only. This stage profiles remaining unfamiliar top-level programs and cross-checks Stage 80 amount evidence; it does not promote candidates into the confirmed ledger.",
  method: "For each candidate transaction invoking one of the four remaining unfamiliar top-level programs, decode the instruction data, record the candidate wallet/PUNCH mint/recipient token-account account positions, and independently check successful execution, positive PUNCH balance delta and exact Stage 80 candidate amount.",
  summary,
  transactions,
  errors
}, null, 2));
console.log("Stage 85 summary", JSON.stringify(summary, null, 2));
