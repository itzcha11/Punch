import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const PROFILE = JSON.parse(fs.readFileSync("trade-attribution-transfer-authority-profile.json", "utf8"));
const ACCOUNT_INFO = JSON.parse(fs.readFileSync("trade-attribution-authority-account-info.json", "utf8"));
const OUTPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const CORRECTED = JSON.parse(fs.readFileSync("trade-attribution-stage53-corrected-owner-deltas.json", "utf8"));
if (CORRECTED.mint !== MINT || CORRECTED.summary?.coverageComplete !== true ||
    CORRECTED.summary?.inspected !== 12832 || CORRECTED.transactions?.length !== 12832) {
  throw new Error("Stage 53 corrected owner-delta evidence is incomplete or mismatched");
}
const correctedBySignature = new Map(CORRECTED.transactions.map(x => [x.signature, x.correctedOwnerDeltas]));
if (PROFILE.transactionFindings.length !== 12832) throw new Error("Unexpected profile transaction count");
for (const tx of PROFILE.transactionFindings) {
  const deltas = correctedBySignature.get(tx.signature);
  if (!deltas) throw new Error("Missing corrected owner deltas for " + tx.signature);
  tx.ownerDeltas = deltas;
}
if (PROFILE.mint !== MINT || ACCOUNT_INFO.mint !== MINT || ACCOUNT_INFO.version !== 2 ||
    !Array.isArray(PROFILE.transactionFindings) || !Array.isArray(ACCOUNT_INFO.authorities) ||
    !Array.isArray(ACCOUNT_INFO.counterparties) || (ACCOUNT_INFO.source?.addressesQueried || 0) < 2000) {
  throw new Error("Wallet candidate evaluation inputs do not match PUNCH");
}

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const PROGRAM_NAMES = {
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA": "PumpSwap AMM",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "Pump.fun bonding curve",
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo": "Meteora DLMM",
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc": "Orca Whirlpools",
  "FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P": "HawkFi"
};

const addressInfo = new Map();
for (const item of ACCOUNT_INFO.authorities) addressInfo.set(item.authority, item.accountInfo || {});
for (const item of ACCOUNT_INFO.counterparties || []) {
  if (!addressInfo.has(item.address)) addressInfo.set(item.address, item);
}
function info(address) { return addressInfo.get(address) || {}; }
function isOnCurveWallet(address) {
  const x = info(address);
  return x.isOnCurve === true && (
    x.accountClass === "system-owned-on-curve-wallet" ||
    x.accountClass === "on-curve-keypair-compatible-not-present" ||
    x.addressType === "on-curve-keypair-compatible"
  );
}
function isProgramOrPda(address) {
  const x = info(address);
  return x.accountClass === "program-owned-account" ||
    x.accountClass === "system-owned-off-curve-pda" ||
    x.accountClass === "off-curve-pda-not-present" ||
    x.addressType === "off-curve-pda";
}
function amount(value) {
  const s = String(value ?? "");
  return /^\d+$/.test(s) ? BigInt(s) : 0n;
}
function directionFromFlows(incoming, outgoing, delta) {
  if (incoming > outgoing) return "buy";
  if (outgoing > incoming) return "sell";
  if (incoming > 0n && outgoing > 0n) return "routed-through";
  if (delta > 0n) return "buy";
  if (delta < 0n) return "sell";
  return "no-net-delta";
}

const walletStats = new Map();
const results = [];
const counts = {
  inspected: 0,
  singleOnCurveOwner: 0,
  multipleOnCurveOwners: 0,
  noOnCurveOwner: 0,
  ataOnlyEvidenceTransactions: 0,
  signerOnlyEvidenceTransactions: 0,
  ambiguousFallbackParticipants: 0,
  ambiguousMultipleNonzeroOwnerDeltas: 0,
  ambiguousMultipleZeroDeltaOwners: 0,
  singleOwnerWithPoolOrPdaCounterparty: 0,
  singleOwnerWithNetPUNCHDelta: 0,
  buys: 0,
  sells: 0,
  routedThrough: 0,
  noNetDelta: 0,
  ataWalletEvidence: 0,
  signerEvidence: 0
};
const get = (map, key, make) => {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
};

for (const tx of PROFILE.transactionFindings) {
  counts.inspected++;
  const signers = new Set(tx.signers || []);
  const ataWallets = new Set(tx.ataWallets || []);
  const changedOwners = new Set(tx.changedOwners || []);
  const transferOwners = new Set(tx.transferOwners || []);
  const edges = tx.punchTransfers || [];
  const owners = new Set([
    ...changedOwners, ...transferOwners,
    ...edges.flatMap(x => [x.sourceOwner, x.destinationOwner].filter(Boolean))
  ]);
  const ownerCandidates = [...owners].filter(isOnCurveWallet);
  const ataCandidates = [...ataWallets].filter(isOnCurveWallet);
  const signerCandidates = [...signers].filter(isOnCurveWallet);
  const programOrPdaCounterparties = [...owners].filter(isProgramOrPda);
  const deltaMap = new Map((tx.ownerDeltas || []).map(x => [x.owner, x.deltaRaw]));
  const allParticipants = new Set([...ownerCandidates, ...ataCandidates, ...signerCandidates]);

  const participantEvidence = [...allParticipants].map(wallet => {
    const deltaRaw = deltaMap.get(wallet) || "0";
    const delta = BigInt(deltaRaw);
    let incoming = 0n, outgoing = 0n;
    for (const edge of edges) {
      const raw = amount(edge.amountRaw);
      if (edge.destinationOwner === wallet) incoming += raw;
      if (edge.sourceOwner === wallet) outgoing += raw;
    }
    const direction = directionFromFlows(incoming, outgoing, delta);
    return {
      wallet, deltaRaw, direction,
      incomingRaw: incoming.toString(), outgoingRaw: outgoing.toString(),
      signer: signers.has(wallet), ataWallet: ataWallets.has(wallet),
      transferAuthority: (tx.transferAuthorities || []).includes(wallet),
      sourceOwner: edges.some(x => x.sourceOwner === wallet),
      destinationOwner: edges.some(x => x.destinationOwner === wallet)
    };
  });

  let selected = null;
  let classification = "no-oncurve-wallet-evidence";
  let confidence = "none";
  const nonzeroOwnerParticipants = participantEvidence.filter(x =>
    ownerCandidates.includes(x.wallet) && BigInt(x.deltaRaw) !== 0n
  );

  if (ownerCandidates.length === 1) counts.singleOnCurveOwner++;
  else if (ownerCandidates.length > 1) counts.multipleOnCurveOwners++;
  else counts.noOnCurveOwner++;

  // Only a unique PUNCH owner with a non-zero net balance movement can be
  // selected as the trader. Signers and ATA creators remain supporting clues,
  // never substitute attribution when no PUNCH owner is established.
  if (nonzeroOwnerParticipants.length === 1) {
    selected = nonzeroOwnerParticipants[0];
    if (programOrPdaCounterparties.length) {
      classification = "single-wallet-opposite-program-or-pda";
      confidence = "high";
      counts.singleOwnerWithPoolOrPdaCounterparty++;
    } else {
      classification = "single-oncurve-owner-with-net-punch-delta";
      confidence = "medium";
    }
    counts.singleOwnerWithNetPUNCHDelta++;
  } else if (nonzeroOwnerParticipants.length > 1) {
    classification = "ambiguous-multiple-nonzero-oncurve-owners";
    confidence = "ambiguous";
    counts.ambiguousMultipleNonzeroOwnerDeltas++;
  } else if (ownerCandidates.length === 1) {
    const owner = participantEvidence.find(x => x.wallet === ownerCandidates[0]);
    classification = owner?.direction === "routed-through"
      ? "single-owner-routed-through-no-net-delta"
      : "single-oncurve-owner-no-net-delta";
    confidence = "low";
    counts.noNetDelta++;
  } else if (ownerCandidates.length > 1) {
    classification = "ambiguous-multiple-oncurve-owners-no-net-delta";
    confidence = "ambiguous";
    counts.ambiguousMultipleZeroDeltaOwners++;
  } else {
    if (ataCandidates.length === 1) {
      classification = "no-oncurve-owner-punch-ata-only";
      confidence = "low";
      counts.ataOnlyEvidenceTransactions++;
    } else if (ataCandidates.length > 1) {
      classification = "ambiguous-multiple-punch-ata-wallets-no-owner";
      confidence = "ambiguous";
      counts.ambiguousFallbackParticipants++;
    } else if (signerCandidates.length === 1) {
      classification = "no-oncurve-owner-signer-only";
      confidence = "low";
      counts.signerOnlyEvidenceTransactions++;
    } else if (signerCandidates.length > 1) {
      classification = "ambiguous-multiple-signers-no-owner";
      confidence = "ambiguous";
      counts.ambiguousFallbackParticipants++;
    }
  }

  if (selected) {
    if (selected.direction === "buy") counts.buys++;
    else if (selected.direction === "sell") counts.sells++;
    else if (selected.direction === "routed-through") counts.routedThrough++;
    else counts.noNetDelta++;
    if (selected.ataWallet) counts.ataWalletEvidence++;
    if (selected.signer) counts.signerEvidence++;

    const stats = get(walletStats, selected.wallet, () => ({
      wallet: selected.wallet, transactions: 0, buys: 0, sells: 0,
      routedThrough: 0, noNetDelta: 0, signerTransactions: 0, ataTransactions: 0,
      ownerEvidenceTransactions: 0, signerOnlyTransactions: 0, ataOnlyTransactions: 0,
      poolOrPdaCounterpartyTransactions: 0, totalIncomingRaw: 0n, totalOutgoingRaw: 0n,
      totalNetDeltaRaw: 0n, examples: []
    }));
    stats.transactions++;
    if (selected.direction === "buy") stats.buys++;
    else if (selected.direction === "sell") stats.sells++;
    else if (selected.direction === "routed-through") stats.routedThrough++;
    else stats.noNetDelta++;
    if (selected.signer) stats.signerTransactions++;
    if (selected.ataWallet) stats.ataTransactions++;
    if (ownerCandidates.includes(selected.wallet)) stats.ownerEvidenceTransactions++;
    else if (ataCandidates.includes(selected.wallet)) stats.ataOnlyTransactions++;
    else stats.signerOnlyTransactions++;
    if (programOrPdaCounterparties.length) stats.poolOrPdaCounterpartyTransactions++;
    stats.totalIncomingRaw += BigInt(selected.incomingRaw);
    stats.totalOutgoingRaw += BigInt(selected.outgoingRaw);
    stats.totalNetDeltaRaw += BigInt(selected.deltaRaw);
    if (stats.examples.length < 5) stats.examples.push(tx.signature);
  }

  results.push({
    signature: tx.signature, category: tx.category,
    signers: [...signers], ataWallets: [...ataWallets],
    changedOwners: [...changedOwners],
    ownerCandidates: ownerCandidates,
    ataCandidates, signerCandidates,
    participantEvidence,
    programOrPdaCounterparties: programOrPdaCounterparties.map(address => ({
      address, ownerProgram: info(address).ownerProgram || null,
      programName: PROGRAM_NAMES[info(address).ownerProgram] || null,
      accountClass: info(address).accountClass || null
    })),
    transferAuthorities: tx.transferAuthorities || [],
    punchTransfers: edges,
    classification, confidence,
    suggestedWallet: selected?.wallet || null,
    candidateSource: selected
      ? ownerCandidates.includes(selected.wallet) ? "punch-token-account-owner"
      : ataCandidates.includes(selected.wallet) ? "associated-token-account-wallet"
      : "transaction-signer-only"
      : null,
    direction: selected?.direction || "unknown"
  });
}

const rankedWallets = [...walletStats.values()].map(x => ({
  ...x,
  totalIncomingRaw: x.totalIncomingRaw.toString(),
  totalOutgoingRaw: x.totalOutgoingRaw.toString(),
  totalNetDeltaRaw: x.totalNetDeltaRaw.toString()
})).sort((a,b) => b.transactions - a.transactions);

const programPoolTransfers = {};
for (const item of ACCOUNT_INFO.authorities) {
  const program = item.accountInfo?.ownerProgram;
  if (!program || program === SYSTEM_PROGRAM) continue;
  const name = PROGRAM_NAMES[program] || program;
  const entry = programPoolTransfers[name] || (programPoolTransfers[name] = {
    program, authorities: 0, transfers: 0, transactions: 0
  });
  entry.authorities++;
  entry.transfers += item.transfers || 0;
  entry.transactions += item.transactions || 0;
}

const output = {
  version: 2, mint: MINT, createdAt: new Date().toISOString(),
  scope: "evidence-based wallet candidate evaluation across all 12,832 parsed unresolved PUNCH swaps; automatic attribution requires exactly one on-curve PUNCH owner with non-zero net PUNCH delta; signer-only and ATA-only matches are retained as clues but never selected as traders; production records are untouched",
  source: {
    unresolvedSignatures: PROFILE.source?.unresolvedSignatures,
    parsedUnresolvedSignatures: PROFILE.source?.parsedUnresolvedSignatures,
    missingUnresolvedSignatures: PROFILE.source?.missingUnresolvedSignatures,
    transferAuthorities: PROFILE.summary?.uniqueTransferAuthorities,
    accountAddressesClassified: addressInfo.size,
    accountInfoVersion: ACCOUNT_INFO.version,
    addressesQueried: ACCOUNT_INFO.source?.addressesQueried,
    ataEvidenceScope: "PUNCH mint only"
  },
  summary: {
    ...counts,
    walletCandidates: rankedWallets.length,
    classificationCounts: results.reduce((m,x) => (m[x.classification]=(m[x.classification]||0)+1,m), {}),
    confidenceCounts: results.reduce((m,x) => (m[x.confidence]=(m[x.confidence]||0)+1,m), {}),
    programPoolTransfers
  },
  topWalletCandidates: rankedWallets.slice(0, 500),
  transactions: results
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log(JSON.stringify({
  source: output.source, summary: output.summary,
  topWalletCandidates: rankedWallets.slice(0, 40).map(x => ({
    wallet:x.wallet, transactions:x.transactions, buys:x.buys, sells:x.sells,
    routedThrough:x.routedThrough, noNetDelta:x.noNetDelta,
    signerTransactions:x.signerTransactions, ataTransactions:x.ataTransactions,
    ownerEvidenceTransactions:x.ownerEvidenceTransactions,
    signerOnlyTransactions:x.signerOnlyTransactions,
    ataOnlyTransactions:x.ataOnlyTransactions,
    poolOrPdaCounterpartyTransactions:x.poolOrPdaCounterpartyTransactions
  }))
}, null, 2));
