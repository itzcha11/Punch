import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const STAGE69 = "trade-attribution-stage69-program-scoped-swap-audit.json";
const STAGE71 = "trade-attribution-stage71-main-wallet-recipient-reclassification.json";
const ACCOUNT_INFO = "trade-attribution-authority-account-info.json";
const OUTPUT = "trade-attribution-stage72-residual-sell-contradictions.json";

function readJson(path) { return JSON.parse(fs.readFileSync(path, "utf8")); }
function scopedInstructions(logs) {
  const stack = [], result = [];
  for (const line of logs || []) {
    const invoke = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \\[(\\d+)\\]/);
    if (invoke) { const depth = Number(invoke[2]); stack.length = Math.max(0, depth - 1); stack[depth - 1] = invoke[1]; continue; }
    const ix = line.match(/^Program log: Instruction:\\s*([A-Za-z0-9_]+)/i);
    if (ix) result.push({ programId: stack.at(-1) || null, name: ix[1], log: line });
    const ended = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);
    if (ended) { const index = stack.lastIndexOf(ended[1]); if (index >= 0) stack.length = index; }
  }
  return result;
}
const stage69 = readJson(STAGE69), stage71 = readJson(STAGE71), accountInfo = readJson(ACCOUNT_INFO);
if (stage69.mint !== MINT || stage69.rows?.length !== 1122) throw new Error("Stage 69 candidate audit incomplete");
if (stage71.mint !== MINT || stage71.summary?.rowsReclassifiedOutOfHighConfidenceCandidates !== 212) throw new Error("Stage 71 recipient audit incomplete");
const removed = new Set(stage71.rows.map(x => x.signature));
const contradictions = stage69.rows.filter(r =>
  r.candidatePunchDirection === "buy" &&
  BigInt(r.candidatePunchDeltaRaw || "0") > 0n &&
  (r.pumpSwapInstructions || []).some(x => /^Sell/i.test(x.name))
);
const residual = contradictions.filter(r => !removed.has(r.signature));
if (contradictions.length !== 117 || residual.length !== 2) {
  throw new Error("Expected 117 Stage 69 contradictions and exactly 2 outside Stage 71; found " + contradictions.length + " and " + residual.length);
}
const parsed = new Map();
const batchFiles = fs.readdirSync(".").filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")).sort();
for (const file of batchFiles) {
  const batch = readJson(file);
  if (batch.version !== 1 || batch.mint !== MINT || !Array.isArray(batch.transactions)) throw new Error("Invalid parsed batch " + file);
  for (const tx of batch.transactions) {
    if (!tx.signature) continue;
    if (parsed.has(tx.signature)) throw new Error("Duplicate parsed signature " + tx.signature);
    parsed.set(tx.signature, { tx, file });
  }
}
function metadata(address) {
  if (!address) return null;
  const authority = (accountInfo.authorities || []).find(x => x.authority === address);
  if (authority) return authority.accountInfo || authority;
  const counterparty = (accountInfo.counterparties || []).find(x => x.address === address);
  return counterparty || null;
}
const rows = residual.map(row => {
  const found = parsed.get(row.signature);
  if (!found) throw new Error("Missing parsed transaction " + row.signature);
  const tx = found.tx;
  const candidate = row.wallet;
  const authorities = [...new Set((tx.punchTransfers || []).flatMap(t => [t.authority, t.sourceOwner, t.destinationOwner]).filter(Boolean))];
  const relatedAddresses = [...new Set([candidate, ...authorities, ...(tx.signers || [])])];
  return {
    signature: row.signature,
    parsedEvidenceFile: found.file,
    candidate: {
      wallet: candidate,
      stage69Direction: row.candidatePunchDirection,
      stage69DeltaRaw: row.candidatePunchDeltaRaw,
      candidateReceivesPunchDirectly: row.candidateReceivesPunchDirectly,
      candidateSendsPunchDirectly: row.candidateSendsPunchDirectly,
      isSigner: (tx.signers || []).includes(candidate),
      accountMetadata: metadata(candidate)
    },
    programScopedInstructions: scopedInstructions(tx.logMessages || []),
    directCandidateTransfers: row.punchTransfers,
    allPunchTransfers: tx.punchTransfers || [],
    participantEvidence: tx.participantEvidence || [],
    programOrPdaCounterparties: tx.programOrPdaCounterparties || [],
    signers: tx.signers || [],
    lamportDeltas: tx.lamportDeltas || [],
    feeLamports: tx.feeLamports ?? null,
    prePunchBalances: tx.prePunchBalances || [],
    postPunchBalances: tx.postPunchBalances || [],
    relatedAddressMetadata: relatedAddresses.map(address => ({ address, metadata: metadata(address) })),
    logMessages: tx.logMessages || [],
    parsedTransactionKeys: Object.keys(tx)
  };
});
const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Focused transaction-level evidence extraction for the two Stage 69 buy-direction candidates that also contain PumpSwap Sell instructions and are not among the 212 HawkFi-to-main-wallet rows reclassified in Stage 71. This is an evidence extraction, not an attribution decision. No production writes.",
  method: "Join the two residual signatures to the original finalized parsed transaction batches. Preserve all PUNCH transfer edges, participant/owner deltas, signer identities, SOL/fee movements, pre/post PUNCH balances, program-scoped instruction labels, logs and available account metadata. Do not promote or demote either candidate automatically.",
  summary: {
    stage69SellWithPositiveCandidateDelta: contradictions.length,
    coveredByStage71HawkFiRecipientReview: contradictions.length - residual.length,
    residualTransactionsInspected: rows.length,
    parsedTransactionsFound: rows.length,
    parsedTransactionsMissing: 0,
    candidateWallets: [...new Set(rows.map(x => x.candidate.wallet))],
    confirmedTransactions: 0,
    productionChanges: 0
  },
  rows
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Stage 72 residual contradiction evidence:", JSON.stringify(output.summary, null, 2));
console.log("Wrote " + OUTPUT);
