import fs from "node:fs";

const stage80 = JSON.parse(fs.readFileSync("input/stage80.json", "utf8"));
const stage81 = JSON.parse(fs.readFileSync("input/stage81.json", "utf8"));
const bySig = new Map(stage80.results.map(x => [x.signature, x]));
const PROGRAM = "s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC";
const PUNCH = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";

function decode58(s) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const ch of s) n = n * 58n + BigInt(alphabet.indexOf(ch));
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

const rows = [];
const errors = [];
for (const row of stage81.results) {
  const bitget = (row.touchedInstructions || []).filter(ix => ix.programId === PROGRAM);
  if (!bitget.length) continue;
  const evidence = bySig.get(row.signature);
  if (!evidence) { errors.push({signature: row.signature, reason: "missing Stage 80 evidence"}); continue; }
  for (const ix of bitget) {
    let bytes;
    try { bytes = decode58(ix.data || ""); }
    catch { errors.push({signature: row.signature, reason: "instruction data decode failed"}); continue; }
    const ac = ix.accounts || [];
    const wallet = row.wallet;
    const atas = new Set(row.recipientTokenAccounts || []);
    const candidateAta = ac[11];
    rows.push({
      signature: row.signature,
      wallet,
      feePayer: evidence.feePayer,
      discriminator: bytes.subarray(0, 8).toString("hex"),
      instructionDataLength: bytes.length,
      instructionDataHex: bytes.toString("hex"),
      accountCount: ac.length,
      recipientWalletAtIndex3: ac[3] === wallet,
      punchMintAtIndex7: ac[7] === PUNCH,
      recipientTokenAccountAtIndex11: !!candidateAta && atas.has(candidateAta),
      account3: ac[3] || null,
      account7: ac[7] || null,
      account11: candidateAta || null,
      punchDeltaRaw: evidence.punchDeltaRaw,
      candidatePunchAmountRaw: evidence.candidatePunchAmountRaw,
      exactPunchAmount: evidence.exactPunchAmount === true,
      positivePunchDelta: BigInt(evidence.punchDeltaRaw || "0") > 0n,
      successfulTransaction: !evidence.transactionError,
      transferAuthority: evidence.transferAuthority || null,
      otherProgramInstructions: Object.keys(row.allProgramCounts || {}).filter(p => p !== PROGRAM)
    });
  }
}

const unique = new Map(rows.map(x => [x.signature, x]));
const records = [...unique.values()];
const by = (key) => records.reduce((a,x)=>(a[x[key]]=(a[x[key]]||0)+1,a),{});
const summary = {
  bitgetCandidateTransactions: records.length,
  instructionDiscriminators: by("discriminator"),
  instructionDataLengths: by("instructionDataLength"),
  accountCounts: by("accountCount"),
  recipientWalletAtIndex3: records.filter(x=>x.recipientWalletAtIndex3).length,
  punchMintAtIndex7: records.filter(x=>x.punchMintAtIndex7).length,
  recipientAtaAtIndex11: records.filter(x=>x.recipientTokenAccountAtIndex11).length,
  allThreeAccountRolesMatch: records.filter(x=>x.recipientWalletAtIndex3 && x.punchMintAtIndex7 && x.recipientTokenAccountAtIndex11).length,
  successfulTransactions: records.filter(x=>x.successfulTransaction).length,
  positivePunchDeltas: records.filter(x=>x.positivePunchDelta).length,
  exactPunchAmountMatches: records.filter(x=>x.exactPunchAmount).length,
  allEvidenceConditionsMatch: records.filter(x=>x.successfulTransaction && x.positivePunchDelta && x.exactPunchAmount && x.recipientWalletAtIndex3 && x.punchMintAtIndex7 && x.recipientTokenAccountAtIndex11).length,
  uniqueRecipientWallets: new Set(records.map(x=>x.wallet)).size,
  productionChanges: 0
};
fs.writeFileSync("trade-attribution-stage84-bitget-instruction-audit.json", JSON.stringify({
  version: 1,
  scope: "Investigation only. This stage audits Bitget instruction evidence and does not promote candidates into the confirmed ledger.",
  method: "Match the Bitget DEX aggregator instruction, decode its discriminator and payload, and independently verify recipient wallet, PUNCH mint, recipient-owned PUNCH token account, successful transaction, positive PUNCH delta and exact candidate amount against Stage 80/81 evidence.",
  summary, transactions: records, errors
}, null, 2));
console.log("Stage 84 summary", JSON.stringify(summary, null, 2));
