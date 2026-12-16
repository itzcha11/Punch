import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const PROFILE = JSON.parse(fs.readFileSync("trade-attribution-transfer-authority-profile.json", "utf8"));
const ACCOUNT_INFO = JSON.parse(fs.readFileSync("trade-attribution-authority-account-info.json", "utf8"));
const OUTPUT = "trade-attribution-wallet-candidate-evaluation.json";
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
for (const item of ACCOUNT_INFO.authorities) {
  addressInfo.set(item.authority, item.accountInfo || {});
}
for (const item of ACCOUNT_INFO.counterparties || []) {
  if (!addressInfo.has(item.address)) addressInfo.set(item.address, item);
}
function info(address) {
  return addressInfo.get(address) || {};
}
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

const walletStats = new Map();
const results = [];
const counts = {
  inspected: 0,
  singleOnCurveWallet: 0,
  multipleOnCurveWallets: 0,
  noOnCurveWalletEvidence: 0,
  singleWalletWithPoolOrPdaCounterparty: 0,
  singleWalletWithNetPUNCHDelta: 0,
  ambiguousMultipleNonzeroWallets: 0,
  ambiguousMultipleZeroDeltaWallets: 0,
  singleWalletWithAtaEvidence: 0,
  singleWalletWithSignerEvidence: 0,
  buys: 0,
  sells: 0,
  noNetDelta: 0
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
    ...changedOwners,
    ...transferOwners,
    ...edges.flatMap(x => [x.sourceOwner, x.destinationOwner].filter(Boolean))
  ]);
  const candidates = [...owners].filter(isOnCurveWallet);
  const programOrPdaCounterparties = [...owners].filter(isProgramOrPda);
  const deltaMap = new Map((tx.ownerDeltas || []).map(x => [x.owner, x.deltaRaw]));
  const candidateEvidence = candidates.map(wallet => {
    const deltaRaw = deltaMap.get(wallet) || "0";
    const delta = BigInt(deltaRaw);
    return {
      wallet,
      deltaRaw,
      direction: delta > 0n ? "buy" : delta < 0n ? "sell" : "no-net-delta",
      signer: signers.has(wallet),
      ataWallet: ataWallets.has(wallet),
      transferAuthority: (tx.transferAuthorities || []).includes(wallet),
      sourceOwner: edges.some(x => x.sourceOwner === wallet),
      destinationOwner: edges.some(x => x.destinationOwner === wallet)
    };
  });
  const ataCandidates = candidateEvidence.filter(x => x.ataWallet);
  const signerCandidates = candidateEvidence.filter(x => x.signer);
  let classification = "no-oncurve-wallet-evidence";
  let suggestedWallet = null;
  let confidence = "none";
  let direction = "unknown";

  const nonzeroCandidates = candidateEvidence.filter(x => BigInt(x.deltaRaw) !== 0n);
  if (candidateEvidence.length === 1) counts.singleOnCurveWallet++;
  else if (candidateEvidence.length > 1) counts.multipleOnCurveWallets++;

  if (nonzeroCandidates.length === 1) {
    const candidate = nonzeroCandidates[0];
    suggestedWallet = candidate.wallet;
    direction = candidate.direction;
    counts.singleWalletWithNetPUNCHDelta++;
    if (programOrPdaCounterparties.length) {
      classification = "single-wallet-net-punch-delta-opposite-program-or-pda";
      confidence = "high";
      counts.singleWalletWithPoolOrPdaCounterparty++;
    } else {
      classification = "single-wallet-net-punch-delta";
      confidence = "medium";
    }
    if (candidate.direction === "buy") counts.buys++;
    else if (candidate.direction === "sell") counts.sells++;
    if (candidate.ataWallet) counts.singleWalletWithAtaEvidence++;
    if (candidate.signer) counts.singleWalletWithSignerEvidence++;

    const stats = get(walletStats, candidate.wallet, () => ({
      wallet: candidate.wallet, transactions: 0, buys: 0, sells: 0,
      noNetDelta: 0, signerTransactions: 0, ataTransactions: 0,
      poolOrPdaCounterpartyTransactions: 0, totalPositiveRaw: 0n, totalNegativeRaw: 0n,
      examples: []
    }));
    stats.transactions++;
    if (candidate.direction === "buy") {
      stats.buys++;
      stats.totalPositiveRaw += BigInt(candidate.deltaRaw);
    } else if (candidate.direction === "sell") {
      stats.sells++;
      stats.totalNegativeRaw += BigInt(candidate.deltaRaw);
    }
    if (candidate.signer) stats.signerTransactions++;
    if (candidate.ataWallet) stats.ataTransactions++;
    if (programOrPdaCounterparties.length) stats.poolOrPdaCounterpartyTransactions++;
    if (stats.examples.length < 5) stats.examples.push(tx.signature);
  } else if (nonzeroCandidates.length > 1) {
    classification = "ambiguous-multiple-nonzero-oncurve-wallets";
    confidence = "ambiguous";
    counts.ambiguousMultipleNonzeroWallets++;
  } else if (candidateEvidence.length === 1) {
    classification = "single-oncurve-wallet-no-net-delta";
    confidence = "low";
    direction = "unknown";
    counts.noNetDelta++;
  } else if (candidateEvidence.length > 1) {
    classification = "ambiguous-multiple-oncurve-wallets-no-net-delta";
    confidence = "ambiguous";
    counts.ambiguousMultipleZeroDeltaWallets++;
  } else {
    counts.noOnCurveWalletEvidence++;
  }

  results.push({
    signature: tx.signature,
    category: tx.category,
    signers: [...signers],
    ataWallets: [...ataWallets],
    changedOwners: [...changedOwners],
    candidateWallets: candidateEvidence,
    programOrPdaCounterparties: programOrPdaCounterparties.map(address => ({
      address,
      ownerProgram: info(address).ownerProgram || null,
      programName: PROGRAM_NAMES[info(address).ownerProgram] || null,
      accountClass: info(address).accountClass || null
    })),
    transferAuthorities: tx.transferAuthorities || [],
    punchTransfers: edges,
    classification,
    confidence,
    suggestedWallet,
    direction
  });
}

const rankedWallets = [...walletStats.values()]
  .map(x => ({
    ...x,
    totalPositiveRaw: x.totalPositiveRaw.toString(),
    totalNegativeRaw: x.totalNegativeRaw.toString()
  }))
  .sort((a,b) => b.transactions - a.transactions);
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
  version: 2,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "candidate attribution evaluation across all parsed unresolved PUNCH swaps; a unique non-zero on-curve owner delta is preferred over zero-delta signers or intermediaries; multiple non-zero owners remain ambiguous; no production trades or leaderboard records are modified",
  source: {
    unresolvedSignatures: PROFILE.source?.unresolvedSignatures,
    parsedUnresolvedSignatures: PROFILE.source?.parsedUnresolvedSignatures,
    missingUnresolvedSignatures: PROFILE.source?.missingUnresolvedSignatures,
    transferAuthorities: PROFILE.summary?.uniqueTransferAuthorities,
    accountAddressesClassified: addressInfo.size,
    accountInfoVersion: ACCOUNT_INFO.version,
    addressesQueried: ACCOUNT_INFO.source?.addressesQueried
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
  source: output.source,
  summary: output.summary,
  topWalletCandidates: rankedWallets.slice(0, 30).map(x => ({
    wallet: x.wallet, transactions: x.transactions, buys: x.buys, sells: x.sells,
    noNetDelta: x.noNetDelta, signerTransactions: x.signerTransactions,
    ataTransactions: x.ataTransactions, poolOrPdaCounterpartyTransactions: x.poolOrPdaCounterpartyTransactions
  }))
}, null, 2));
