import fs from "node:fs";
import { PublicKey } from "@solana/web3.js";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const INPUT = "trade-attribution-transfer-authority-profile.json";
const OUTPUT = "trade-attribution-authority-account-info.json";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.version !== 1 || !Array.isArray(report.topAuthorities) ||
    !Array.isArray(report.transactionFindings)) {
  throw new Error("Transfer-authority profile input mismatch");
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function rpc(method, params) {
  let lastError;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(30000)
      });
      if (response.ok) {
        const data = await response.json();
        if (data.error) throw new Error(JSON.stringify(data.error));
        return data.result;
      }
      lastError = new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 250)}`);
      if (response.status !== 429 && response.status < 500) throw lastError;
    } catch (error) { lastError = error; }
    if (attempt < 5) await sleep(Math.min(1000 * 2 ** attempt, 15000));
  }
  throw lastError || new Error("Helius RPC request failed");
}

const authorityMap = new Map((report.allAuthorities || report.topAuthorities).map(x => [x.authority, x]));
const addresses = new Set(authorityMap.keys());
for (const edge of report.allAuthorityOwnerEdges || report.topAuthorityOwnerEdges || []) {
  if (edge.sourceOwner) addresses.add(edge.sourceOwner);
  if (edge.destinationOwner) addresses.add(edge.destinationOwner);
}
for (const tx of report.transactionFindings || []) {
  for (const signer of tx.signers || []) addresses.add(signer);
  for (const wallet of tx.ataWallets || []) addresses.add(wallet);
}
// Include every address that can participate in attribution, not just frequent
// transfer authorities and their counterparties. Missing metadata must not be
// mistaken for evidence that an owner is not a wallet.
for (const tx of report.transactionFindings) {
  for (const address of [
    ...(tx.signers || []),
    ...(tx.ataWallets || []),
    ...(tx.changedOwners || []),
    ...(tx.transferOwners || []),
    ...(tx.ownerDeltas || []).map(x => x.owner),
    ...(tx.transferAuthorities || []),
    ...(tx.punchTransfers || []).flatMap(x => [
      x.authority, x.sourceOwner, x.destinationOwner
    ])
  ]) {
    if (address) addresses.add(address);
  }
}
const keys = [...addresses];
const accounts = new Map();
for (let i = 0; i < keys.length; i += 100) {
  const chunk = keys.slice(i, i + 100);
  const result = await rpc("getMultipleAccounts", [chunk, {
    encoding: "base64", commitment: "finalized"
  }]);
  const values = result?.value || [];
  if (values.length !== chunk.length) throw new Error("getMultipleAccounts response length mismatch");
  values.forEach((account, index) => {
    if (!account) {
      accounts.set(chunk[index], { address: chunk[index], exists: false });
      return;
    }
    const data = Array.isArray(account.data) ? account.data[0] : "";
    accounts.set(chunk[index], {
      address: chunk[index],
      exists: true,
      ownerProgram: account.owner || null,
      executable: !!account.executable,
      lamports: account.lamports ?? null,
      dataLength: typeof data === "string" ? Buffer.from(data, "base64").length : null,
      rentEpoch: account.rentEpoch ?? null
    });
  });
  console.log(`Fetched account metadata ${Math.min(i + chunk.length, keys.length)}/${keys.length}`);
  await sleep(150);
}

function classify(account) {
  try {
    account.isOnCurve = PublicKey.isOnCurve(new PublicKey(account.address).toBytes());
    account.addressType = account.isOnCurve ? "on-curve-keypair-compatible" : "off-curve-pda";
  } catch {
    account.isOnCurve = null;
    account.addressType = "invalid-or-unclassified-address";
  }
  const ownerProgram = account.ownerProgram || null;
  let accountClass = "missing-or-unavailable";
  if (account.exists && ownerProgram && ownerProgram !== SYSTEM_PROGRAM) {
    accountClass = account.executable ? "executable-program" : "program-owned-account";
  } else if (account.exists && ownerProgram === SYSTEM_PROGRAM && (account.dataLength || 0) > 0) {
    accountClass = "system-owned-data-account";
  } else if (account.exists && ownerProgram === SYSTEM_PROGRAM && account.isOnCurve === true) {
    accountClass = "system-owned-on-curve-wallet";
  } else if (account.exists && ownerProgram === SYSTEM_PROGRAM && account.isOnCurve === false) {
    accountClass = "system-owned-off-curve-pda";
  } else if (!account.exists && account.isOnCurve === false) {
    accountClass = "off-curve-pda-not-present";
  } else if (!account.exists && account.isOnCurve === true) {
    accountClass = "on-curve-keypair-compatible-not-present";
  }
  account.accountClass = accountClass;
  return account;
}
for (const [address, account] of accounts) accounts.set(address, classify(account));

const enrichedAuthorities = [...authorityMap.values()].map(authority => ({
  ...authority,
  accountInfo: { ...(accounts.get(authority.authority) || { address: authority.authority, exists: false }) }
}));
const programCounts = {};
for (const item of accounts.values()) {
  const key = !item.exists ? "missing-or-unavailable" : item.ownerProgram || "unknown-owner-program";
  programCounts[key] = (programCounts[key] || 0) + 1;
}
const classCounts = {};
for (const item of accounts.values()) {
  const key = item.accountClass || "unclassified";
  classCounts[key] = (classCounts[key] || 0) + 1;
}
const output = {
  version: 2,
  mint: report.mint,
  createdAt: new Date().toISOString(),
  scope: "account metadata and Ed25519 curve classification for every distinct signer, PUNCH-mint ATA wallet, changed owner, transfer owner, transfer authority and PUNCH transfer counterparty in the parsed unresolved transactions; on-curve means keypair-compatible, not proof of current control",
  source: {
    transferProfileCreatedAt: report.createdAt,
    unresolvedSignatures: report.source?.unresolvedSignatures,
    parsedUnresolvedSignatures: report.source?.parsedUnresolvedSignatures,
    authoritiesQueried: authorityMap.size,
    participantAddresses: new Set((report.transactionFindings || []).flatMap(tx => [...(tx.signers || []), ...(tx.ataWallets || [])])).size,
    addressesQueried: keys.length,
    transactionFindings: report.transactionFindings.length,
    punchAtaWallets: new Set(report.transactionFindings.flatMap(tx => tx.ataWallets || [])).size
  },
  summary: {
    accountClassCounts: classCounts,
    ownerProgramCounts: programCounts,
    addressTypeCounts: [...accounts.values()].reduce((m, x) => (m[x.addressType || "unclassified"] = (m[x.addressType || "unclassified"] || 0) + 1, m), {})
  },
  authorities: enrichedAuthorities,
  counterparties: [...accounts.values()].filter(x => !authorityMap.has(x.address))
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log(JSON.stringify({
  source: output.source,
  summary: output.summary,
  topAuthorities: enrichedAuthorities.slice(0, 25).map(x => ({
    authority: x.authority, transfers: x.transfers, transactions: x.transactions,
    changedOwnerTransactions: x.changedOwnerTransactions,
    sourceOwnerTransactions: x.sourceOwnerTransactions,
    signerTransactions: x.signerTransactions,
    accountClass: x.accountInfo.accountClass,
    ownerProgram: x.accountInfo.ownerProgram,
    dataLength: x.accountInfo.dataLength
  }))
}, null, 2));
