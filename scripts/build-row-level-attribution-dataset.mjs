import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const CANDIDATES = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const UNRESOLVED = "trade-attribution-unresolved.json";
const STAGE65 = "trade-attribution-stage65-signer-only-owner-classification.json";
const STAGE66 = "trade-attribution-stage66-ata-only-owner-classification.json";
const STAGE67 = "trade-attribution-stage67-multiple-owner-delta-review.json";
const STAGE71 = "trade-attribution-stage71-main-wallet-recipient-reclassification.json";
const STAGE72 = "trade-attribution-stage72-residual-sell-contradictions.json";
const STAGE73 = "trade-attribution-stage73-candidate-reconciliation.json";
const OUTPUT = "trade-attribution-row-level-dataset.json";
const AUTHORITY_INFO = "trade-attribution-authority-account-info.json";
const HAWKFI_PROGRAM_ID = "FqGg2Y1FNxMiGd51Q6UETixWQkF5fB92MysbYogRJb3P";
const MAIN_WALLET = "4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh";
const HAWKFI_PROGRAM_PDA_AUTHORITIES = new Set([
  "BsanKBEJAEiKt2pUjAK3HT53ZATz87VgWRAhBp9c6VXy",
  "EQdeyzLQWdLzW4jBKTxboMWBJXhxZfKXuM357ceJEvMJ",
  "BhoLgbxwU2aNfnGWqHanh16tGQ4RV57FFvQ1oV3BU6to",
  "BK1ZrfXNi1hmwhE6WZB3QLA247gomR2VDvooXgnRQz2s",
  "C7RBpvd7JYJajzy6tADthe6fBLDGNz5rrm6r7UcvKyR2",
  "6ETbn64LArFNN4GdVoqDDvCaFSByAGs3wSWCdksARBbB",
  "9sGXsVYtkUnXoUu98dGoLfcJXGN1rWS8xcQeKCo8jLvk",
  "3Xpcufnuj2SYAUS7HfAXoi2tZCpHX1SU1uMDCCkXSCMt"
]);
const EXPECTED_HAWKFI_AUTOMATION_SIGNERS = new Set([
  "HAWK3BVnwptKRFYfVoVGhBc2TYxpyG9jmAbkHeW9tyKE",
  "dche7M2764e8AxNihBdn7uffVzZvTBNeL8x4LZg5E2c"
]);

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function sumRaw(rows, field) {
  return (rows || []).reduce((n, row) => n + BigInt(row[field] || "0"), 0n).toString();
}
function formatRaw(raw, decimals) {
  const n = BigInt(raw || "0");
  const scale = 10n ** BigInt(decimals || 0);
  const whole = n / scale;
  const fraction = (n % scale).toString().padStart(decimals || 0, "0").replace(/0+$/, "");
  return fraction ? whole.toString() + "." + fraction : whole.toString();
}

const candidates = readJson(CANDIDATES);
const manifest = readJson(UNRESOLVED);
const stage65 = readJson(STAGE65);
const stage66 = readJson(STAGE66);
const stage67 = readJson(STAGE67);
const stage71 = readJson(STAGE71);
const stage72 = readJson(STAGE72);
const stage73 = readJson(STAGE73);
const authorityInfo = readJson(AUTHORITY_INFO);

assert(candidates.version === 2 && candidates.mint === MINT, "Candidate report version/mint mismatch");
assert(manifest.version === 1 && manifest.mint === MINT, "Unresolved manifest version/mint mismatch");
assert(candidates.transactions.length === 12832, "Expected exactly 12,832 candidate transactions");
assert(manifest.unresolved.length === 12832, "Expected exactly 12,832 unresolved manifest entries");
assert(stage65.summary.targetTransactions === 2857, "Stage 65 coverage mismatch");
assert(stage66.summary.targetTransactions === 217, "Stage 66 coverage mismatch");
assert(stage67.summary.targetTransactions === 36, "Stage 67 coverage mismatch");
assert(stage71.summary.rowsReclassifiedOutOfHighConfidenceCandidates === 212, "Stage 71 recipient review mismatch");
assert(stage72.summary.residualTransactionsInspected === 2, "Stage 72 residual review mismatch");
assert(stage73.summary.provisionalCandidatesAfterFeeClaimReclassification.total === 909, "Stage 73 candidate reconciliation mismatch");

const intermediarySignatures = new Set(stage71.rows.map(x => x.signature));
const feeClaimSignature = "W2n61J7KvfiEtG2zt81MWGCLzaRYzK1h5vmLW6NLpi7wzYsJzyngYDykDmJccKj34TMSGxQoiCQ15eAR1Rof4N8";
const routedOutputSignature = "4GW9CPvHwT9HAzp82hkvGy6EUScBXCECohv7EH7XSQkwKzQUKLjFb6x2uR8YH1vtBCiPd1km6YEnhcgru8bc1UA3";

const parsed = new Map();
const batchFiles = fs.readdirSync(".").filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")).sort();
for (const file of batchFiles) {
  const batch = readJson(file);
  assert(batch.version === 1 && batch.mint === MINT && Array.isArray(batch.transactions), "Invalid parsed batch: " + file);
  for (const tx of batch.transactions) {
    if (tx.signature) {
      assert(!parsed.has(tx.signature), "Duplicate parsed transaction signature: " + tx.signature);
      parsed.set(tx.signature, { tx, file });
    }
  }
}

const authorityRecords = new Map((authorityInfo.authorities || []).map(x => [x.authority, x]));
for (const address of HAWKFI_PROGRAM_PDA_AUTHORITIES) {
  const metadata = authorityRecords.get(address)?.accountInfo;
  assert(metadata?.ownerProgram === HAWKFI_PROGRAM_ID && metadata?.isOnCurve === false,
    "HawkFi source authority is not a verified off-curve PDA: " + address);
}

const hawkFiProgramPdaRecipientSignatures = new Set();
const hawkFiProgramPdaRecipientAuthorities = new Set();
for (const source of candidates.transactions) {
  const mainWalletPositiveDelta = (source.participantEvidence || []).some(p =>
    p.wallet === MAIN_WALLET && BigInt(p.deltaRaw || "0") > 0n
  );
  if (!mainWalletPositiveDelta) continue;
  const familyInbound = (source.punchTransfers || []).filter(t =>
    HAWKFI_PROGRAM_PDA_AUTHORITIES.has(t.sourceOwner) &&
    t.destinationOwner === MAIN_WALLET &&
    BigInt(t.amountRaw || "0") > 0n
  );
  if (!familyInbound.length) continue;

  const parsedEntry = parsed.get(source.signature);
  assert(parsedEntry, "Missing parsed transaction for HawkFi PDA recipient: " + source.signature);
  const parsedInbound = (parsedEntry.tx.punchTransfers || []).filter(t =>
    HAWKFI_PROGRAM_PDA_AUTHORITIES.has(t.sourceOwner) &&
    t.destinationOwner === MAIN_WALLET &&
    BigInt(t.amountRaw || "0") > 0n
  );
  assert(parsedInbound.length > 0, "Parsed transaction does not independently confirm HawkFi PDA transfer: " + source.signature);
  const signers = new Set(parsedEntry.tx.signers || []);
  assert(!signers.has(MAIN_WALLET), "Main wallet unexpectedly signs HawkFi PDA recipient transaction: " + source.signature);
  assert(signers.size === EXPECTED_HAWKFI_AUTOMATION_SIGNERS.size &&
    [...EXPECTED_HAWKFI_AUTOMATION_SIGNERS].every(x => signers.has(x)),
    "Unexpected signer set in HawkFi PDA recipient transaction: " + source.signature);

  hawkFiProgramPdaRecipientSignatures.add(source.signature);
  for (const transfer of parsedInbound) hawkFiProgramPdaRecipientAuthorities.add(transfer.sourceOwner);
}
assert(hawkFiProgramPdaRecipientSignatures.size === 78,
  "Expected exactly 78 independently verified HawkFi program-PDA recipient rows; found " + hawkFiProgramPdaRecipientSignatures.size);
assert(hawkFiProgramPdaRecipientAuthorities.size === 8,
  "Expected all eight HawkFi program-PDA recipient authorities; found " + hawkFiProgramPdaRecipientAuthorities.size);

const manifestSet = new Set(manifest.unresolved.map(x => x.signature));
assert(manifestSet.size === 12832, "Unresolved manifest has duplicate or missing signatures");

const rows = [];
const statusCounts = {};
const classificationCounts = {};
const directionCounts = { buy: 0, sell: 0, mixed: 0, unknown: 0 };
const candidateWallets = new Set();
let missingParsed = 0;
let totalFees = 0n;
let rowsWithFee = 0;
let totalBuyParticipants = 0;
let totalSellParticipants = 0;
let routedRows = 0;
let unresolvedRows = 0;

for (const source of candidates.transactions) {
  const parsedEntry = parsed.get(source.signature);
  const tx = parsedEntry?.tx || null;
  if (!tx) missingParsed++;

  const participants = (source.participantEvidence || []).filter(p => BigInt(p.deltaRaw || "0") !== 0n);
  const buyers = participants.filter(p => BigInt(p.deltaRaw) > 0n);
  const sellers = participants.filter(p => BigInt(p.deltaRaw) < 0n);
  const routed = (source.participantEvidence || []).filter(p => p.direction === "routed-through");
  const decimals = (tx?.prePunchBalances || tx?.postPunchBalances || []).find(x => Number.isInteger(x.decimals))?.decimals ?? 6;
  const classification = source.classification || "unclassified";
  let status = "unresolved-unclassified";
  let reason = "No supported attribution rule for this transaction.";
  let confidence = source.confidence || "low";

  if (classification === "single-wallet-opposite-program-or-pda" && participants.length === 1) {
    status = "high-confidence-buyer-or-seller-candidate";
    reason = "One nonzero on-curve PUNCH owner delta is present alongside a program/PDA counterparty. Candidate direction follows the owner's net PUNCH delta; independent economic-side validation remains outstanding.";
  } else if (classification === "ambiguous-multiple-nonzero-oncurve-owners" && participants.length > 1) {
    status = "multiple-owner-candidates-not-collapsed";
    reason = "More than one nonzero on-curve owner receives or sends PUNCH. Preserve each participant and amount separately; do not select one wallet as the sole trader.";
  } else if (classification === "single-owner-routed-through-no-net-delta") {
    status = "unresolved-routed-through-no-net-delta";
    reason = "A wallet participates in PUNCH transfers but has zero net PUNCH balance change. Transfer authority or routing participation does not prove it is the economic buyer or seller.";
    routedRows++;
  } else if (classification === "no-oncurve-owner-signer-only") {
    status = "unresolved-signer-is-not-economic-owner";
    reason = "No nonzero on-curve PUNCH owner is identified. Signer presence alone does not establish the buyer or seller.";
  } else if (classification === "ambiguous-multiple-signers-no-owner") {
    status = "unresolved-multiple-signers-no-economic-owner";
    reason = "Multiple signers are present but no nonzero on-curve PUNCH owner is identified. Signers cannot be arbitrarily promoted to traders.";
  } else if (classification === "no-oncurve-owner-punch-ata-only") {
    status = "unresolved-ata-without-economic-owner";
    reason = "ATA association is present but no nonzero on-curve PUNCH owner is identified. ATA/signature association alone is insufficient to identify the economic trader.";
  }

  if (intermediarySignatures.has(source.signature)) {
    status = "reclassified-intermediary-recipient";
    confidence = "reclassified-not-economic-trader";
    reason = "Stage 71 verified this transaction as a direct HawkFi intermediary-to-main-wallet PUNCH recipient row. The receiving wallet is not a transaction signer; retain the PUNCH movement as recipient evidence, not as a buyer attribution.";
  }
  if (hawkFiProgramPdaRecipientSignatures.has(source.signature)) {
    status = "reclassified-hawkfi-program-pda-recipient";
    confidence = "reclassified-not-economic-trader";
    reason = "Independent parsed-batch review confirms a direct PUNCH transfer from one of eight off-curve PDAs owned by the HawkFi program to the main wallet. The recipient is not a signer; all 78 reviewed rows use the same two automation signers and show Meteora liquidity automation with a Jupiter swap. Treat the incoming PUNCH as program-mediated recipient/intermediary evidence, not as proof that the recipient bought PUNCH; the exact fee economics remain unproven.";
  }
  if (source.signature === feeClaimSignature) {
    status = "non-trade-liquidity-fee-claim";
    confidence = "non-trade-receipt";
    reason = "Stage 72/73 shows the positive PUNCH owner delta occurs during Meteora DLMM RemoveLiquidityByRange2/ClaimFee2. The later PumpSwap SellV2 is a separate instruction leg; this PUNCH increase is a liquidity-fee claim, not a PUNCH buy.";
  }
  if (source.signature === routedOutputSignature) {
    status = "high-confidence-buyer-or-seller-candidate";
    confidence = "high-candidate-not-final";
    reason = "Stage 72/73 verifies a two-hop PUNCH transfer from an off-curve PDA through an intermediate PDA to this wallet, alongside a dPro1 Swap. The PumpSwap SellV2 label belongs to another leg of the multi-program route and does not establish that this wallet sold PUNCH. Retain as a buy-side output-recipient candidate, not a confirmed trader.";
  }

  const buyerParticipants = buyers.map(p => ({
    wallet: p.wallet,
    amountRaw: BigInt(p.deltaRaw).toString(),
    amount: formatRaw(p.deltaRaw, decimals),
    evidence: {
      nonzeroOwnerDelta: true,
      ataWallet: !!p.ataWallet,
      signer: !!p.signer,
      transferAuthority: !!p.transferAuthority,
      sourceOwner: !!p.sourceOwner,
      destinationOwner: !!p.destinationOwner
    }
  }));
  const sellerParticipants = sellers.map(p => ({
    wallet: p.wallet,
    amountRaw: (-BigInt(p.deltaRaw)).toString(),
    amount: formatRaw((-BigInt(p.deltaRaw)).toString(), decimals),
    evidence: {
      nonzeroOwnerDelta: true,
      ataWallet: !!p.ataWallet,
      signer: !!p.signer,
      transferAuthority: !!p.transferAuthority,
      sourceOwner: !!p.sourceOwner,
      destinationOwner: !!p.destinationOwner
    }
  }));

  for (const p of [...buyerParticipants, ...sellerParticipants]) candidateWallets.add(p.wallet);
  totalBuyParticipants += buyerParticipants.length;
  totalSellParticipants += sellerParticipants.length;
  const direction = buyers.length && sellers.length ? "mixed" : buyers.length ? "buy" : sellers.length ? "sell" : "unknown";
  directionCounts[direction]++;

  const feeLamports = tx?.feeLamports == null ? null : String(tx.feeLamports);
  if (feeLamports !== null) {
    totalFees += BigInt(feeLamports);
    rowsWithFee++;
  }

  const row = {
    signature: source.signature,
    slot: tx?.slot ?? null,
    blockTime: tx?.blockTime ?? null,
    sourceClassification: classification,
    attributionStatus: status,
    confidence: status === "high-confidence-buyer-or-seller-candidate" ? "high-candidate-not-final" :
      status === "multiple-owner-candidates-not-collapsed" ? "ambiguous" :
      status === "reclassified-intermediary-recipient" || status === "reclassified-hawkfi-program-pda-recipient" ? "reclassified-not-economic-trader" :
      status === "non-trade-liquidity-fee-claim" ? "non-trade-receipt" : "unresolved",
    directionCandidate: direction,
    buyerWallet: buyerParticipants.length === 1 && sellers.length === 0 && status === "high-confidence-buyer-or-seller-candidate" ? buyerParticipants[0].wallet : null,
    sellerWallet: sellerParticipants.length === 1 && buyers.length === 0 && status === "high-confidence-buyer-or-seller-candidate" ? sellerParticipants[0].wallet : null,
    buyerParticipants,
    sellerParticipants,
    routedWallets: routed.map(p => ({
      wallet: p.wallet,
      incomingRaw: String(p.incomingRaw || "0"),
      outgoingRaw: String(p.outgoingRaw || "0"),
      netDeltaRaw: String(p.deltaRaw || "0"),
      signer: !!p.signer,
      transferAuthority: !!p.transferAuthority
    })),
    punchDecimals: decimals,
    punchTransfers: (source.punchTransfers || []).map(t => ({
      type: t.type || null,
      authority: t.authority || null,
      sourceOwner: t.sourceOwner || null,
      destinationOwner: t.destinationOwner || null,
      sourceTokenAccount: t.source || null,
      destinationTokenAccount: t.destination || null,
      amountRaw: String(t.amountRaw || "0")
    })),
    counterparties: source.programOrPdaCounterparties || [],
    signers: source.signers || [],
    fees: {
      networkFeeLamports: feeLamports,
      feePayer: (tx?.lamportDeltas || []).find(x => x.feePayer)?.account || null,
      feePayerLamportDelta: (tx?.lamportDeltas || []).find(x => x.feePayer)?.deltaLamports || null,
      feePayerFeeAdjustedDelta: (tx?.lamportDeltas || []).find(x => x.feePayer)?.feeAdjustedDeltaLamports || null,
      separatedFromPunchAmounts: true
    },
    evidence: {
      participantEvidence: source.participantEvidence || [],
      candidateSource: source.candidateSource || null,
      ownerCandidates: source.ownerCandidates || [],
      parsedEvidenceFile: parsedEntry?.file || null,
      parsedEvidenceAvailable: !!tx,
      unresolvedReason: reason,
      hawkFiProgramPdaRecipient: hawkFiProgramPdaRecipientSignatures.has(source.signature) ? {
        programId: HAWKFI_PROGRAM_ID,
        sourceAuthorities: [...new Set((tx?.punchTransfers || [])
          .filter(t => HAWKFI_PROGRAM_PDA_AUTHORITIES.has(t.sourceOwner) && t.destinationOwner === MAIN_WALLET)
          .map(t => t.sourceOwner))],
        mainWalletIsSigner: false,
        parsedSigners: tx?.signers || [],
        exactFeeEconomicsEstablished: false
      } : null
    }
  };

  rows.push(row);
  statusCounts[status] = (statusCounts[status] || 0) + 1;
  classificationCounts[classification] = (classificationCounts[classification] || 0) + 1;
  if (status.startsWith("unresolved") || status === "multiple-owner-candidates-not-collapsed") unresolvedRows++;
}

assert(rows.length === 12832, "Output row count mismatch");
assert(new Set(rows.map(x => x.signature)).size === 12832, "Output signatures are not unique");
assert(rows.every(x => manifestSet.has(x.signature)), "Output contains signature outside unresolved manifest");
assert(missingParsed === 0, "Parsed evidence missing for " + missingParsed + " transactions");
assert(statusCounts["high-confidence-buyer-or-seller-candidate"] === 831, "Expected 831 provisional candidates after the HawkFi PDA recipient review");
assert(statusCounts["reclassified-intermediary-recipient"] === 212, "Expected 212 direct HawkFi intermediary recipient rows");
assert(statusCounts["reclassified-hawkfi-program-pda-recipient"] === 78, "Expected 78 additional HawkFi program-PDA recipient rows");
assert(statusCounts["non-trade-liquidity-fee-claim"] === 1, "Expected one non-trade liquidity fee claim");
assert(statusCounts["multiple-owner-candidates-not-collapsed"] === 36, "Expected 36 multiple-owner rows");
assert(statusCounts["unresolved-routed-through-no-net-delta"] === 6350, "Expected 6,350 routed-through unresolved rows");
assert(statusCounts["unresolved-signer-is-not-economic-owner"] === 2857, "Expected 2,857 signer-only unresolved rows");
assert(statusCounts["unresolved-multiple-signers-no-economic-owner"] === 2250, "Expected 2,250 multiple-signer unresolved rows");
assert(statusCounts["unresolved-ata-without-economic-owner"] === 217, "Expected 217 ATA-only unresolved rows");
assert(unresolvedRows === 11710, "Expected 11,710 rows to remain explicitly unresolved or ambiguous");

const output = {
  version: 2,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Reconciled row-level dataset for all 12,832 unresolved PUNCH transactions. Incorporates Stage 71 HawkFi recipient exclusions, an independently parsed review of 78 additional HawkFi-program-PDA recipient rows, and Stage 72/73 review of the two residual buy/sell contradictions. The 831 remaining high-confidence rows are provisional candidates only; no transaction is confirmed and production is untouched.",
  method: "Join Stage 54 corrected owner-candidate evidence to the unresolved manifest and all parsed batches. Preserve every nonzero on-curve owner delta, separate network fees, and apply transaction-specific exclusions supported by Stage 71/72/73 plus independent parsed-batch verification of eight HawkFi-program-owned PDA authorities. Never infer a trader from signer, ATA, transfer authority, pool/PDA, or zero-net intermediary evidence alone.",
  sources: {
    unresolvedManifest: UNRESOLVED,
    candidateEvidence: CANDIDATES,
    signerOnlyAudit: STAGE65,
    ataOnlyAudit: STAGE66,
    multipleOwnerAudit: STAGE67,
    hawkFiRecipientReview: STAGE71,
    residualContradictionReview: STAGE72,
    candidateReconciliation: STAGE73,
    hawkFiAuthorityAccountInfo: AUTHORITY_INFO,
    hawkFiProgramPdaAuthorities: [...HAWKFI_PROGRAM_PDA_AUTHORITIES],
    parsedBatchFiles: batchFiles
  },
  summary: {
    totalTransactions: rows.length,
    uniqueSignatures: new Set(rows.map(x => x.signature)).size,
    parsedEvidenceCoverage: rows.length - missingParsed,
    missingParsedEvidence: missingParsed,
    classificationCounts,
    attributionStatusCounts: statusCounts,
    directionCandidateCounts: directionCounts,
    highConfidenceCandidateTransactions: statusCounts["high-confidence-buyer-or-seller-candidate"],
    highConfidenceBuyCandidates: rows.filter(x => x.attributionStatus === "high-confidence-buyer-or-seller-candidate" && x.directionCandidate === "buy").length,
    highConfidenceSellCandidates: rows.filter(x => x.attributionStatus === "high-confidence-buyer-or-seller-candidate" && x.directionCandidate === "sell").length,
    reclassifiedIntermediaryRecipientTransactions: statusCounts["reclassified-intermediary-recipient"],
    reclassifiedHawkFiProgramPdaRecipientTransactions: statusCounts["reclassified-hawkfi-program-pda-recipient"],
    totalReclassifiedIntermediaryAndProgramPdaRecipients: (statusCounts["reclassified-intermediary-recipient"] || 0) + (statusCounts["reclassified-hawkfi-program-pda-recipient"] || 0),
    nonTradeLiquidityFeeClaimTransactions: statusCounts["non-trade-liquidity-fee-claim"],
    routedPunchOutputRecipientBuyCandidates: rows.filter(x => x.signature === routedOutputSignature && x.attributionStatus === "high-confidence-buyer-or-seller-candidate").length,
    multipleOwnerTransactionsKeptSeparate: statusCounts["multiple-owner-candidates-not-collapsed"],
    provisionalCandidatePoolAfterRecipientAndFeeReview: {
      buys: rows.filter(x => x.attributionStatus === "high-confidence-buyer-or-seller-candidate" && x.directionCandidate === "buy").length,
      sells: rows.filter(x => x.attributionStatus === "high-confidence-buyer-or-seller-candidate" && x.directionCandidate === "sell").length,
      total: statusCounts["high-confidence-buyer-or-seller-candidate"]
    },
    routedThroughTransactionsNotMisattributed: routedRows,
    unresolvedOrAmbiguousTransactions: unresolvedRows,
    distinctCandidateWallets: candidateWallets.size,
    buyerParticipantCandidates: totalBuyParticipants,
    sellerParticipantCandidates: totalSellParticipants,
    transactionsWithNetworkFeeEvidence: rowsWithFee,
    totalNetworkFeeLamportsAcrossDataset: totalFees.toString(),
    confirmedTransactions: 0,
    productionChanges: 0
  },
  rows
};

fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Row-level attribution dataset:", JSON.stringify(output.summary, null, 2));
console.log("Wrote " + OUTPUT);
