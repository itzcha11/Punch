import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const SIGNATURES = [
  "3CrEhDngfaG44hQypNANMH7RNFNkHzuRq5Nqc7HLYa1u29VBCUdWXW12uCg634ZdaVJy1QNXKi3UHUhKegLWzWcr",
  "4v7GSVhCPhuLVLzmKvLu2XpS2poojNHHiX2si4o1g6mLYfV5pNBsarNKLY7FYaCiJdfKxz6Ykxrq2smQ5H7gUp5Q",
  "5K85Pj6dqrUu8WCMNRCDssUjcd7fzd4ZCwRHSSzzmdxrWNcD9wXCso6qt53wVfuXJtet8YFz7wXWFnziix1yQpAJ"
];

async function getTransaction(signature) {
  const response = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: signature,
      method: "getTransaction",
      params: [signature, {
        encoding: "json",
        commitment: "finalized",
        maxSupportedTransactionVersion: 1
      }]
    }),
    signal: AbortSignal.timeout(45000)
  });
  if (!response.ok) throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0, 250)}`);
  const payload = await response.json();
  if (payload.error) throw new Error(`${signature}: ${JSON.stringify(payload.error)}`);
  return payload.result;
}

function resolveInstruction(ix, keys) {
  const programId = Number.isInteger(ix.programIdIndex)
    ? keys[ix.programIdIndex]?.pubkey || null
    : ix.programId || null;
  return {
    programId,
    programIdIndex: ix.programIdIndex ?? null,
    accounts: (ix.accounts || []).map(index =>
      Number.isInteger(index) ? { index, pubkey: keys[index]?.pubkey || null } : { index, pubkey: index }
    ),
    data: ix.data || null,
    stackHeight: ix.stackHeight ?? null,
    parsed: ix.parsed || null
  };
}

function tokenBalances(entries) {
  return (entries || []).filter(entry => entry.mint === MINT).map(entry => ({
    accountIndex: entry.accountIndex,
    account: entry.accountIndex,
    owner: entry.owner || null,
    programId: entry.programId || null,
    amountRaw: entry.uiTokenAmount?.amount || "0",
    decimals: entry.uiTokenAmount?.decimals ?? null
  }));
}

const transactions = [];
for (const signature of SIGNATURES) {
  const tx = await getTransaction(signature);
  if (!tx) {
    transactions.push({ signature, found: false });
    continue;
  }
  const message = tx.transaction?.message || {};
  const rawKeys = message.accountKeys || [];
  const keys = rawKeys.map((key, index) => ({
    index,
    pubkey: typeof key === "string" ? key : key?.pubkey || null,
    signer: typeof key === "object" ? key.signer ?? null : null,
    writable: typeof key === "object" ? key.writable ?? null : null
  }));
  const meta = tx.meta || {};
  transactions.push({
    signature,
    found: true,
    slot: tx.slot,
    blockTime: tx.blockTime,
    error: meta.err || null,
    accountKeys: keys,
    prePunchBalances: tokenBalances(meta.preTokenBalances),
    postPunchBalances: tokenBalances(meta.postTokenBalances),
    topLevelInstructions: (message.instructions || []).map(ix => resolveInstruction(ix, keys)),
    innerInstructions: (meta.innerInstructions || []).map(group => ({
      outerInstructionIndex: group.index,
      instructions: (group.instructions || []).map(ix => resolveInstruction(ix, keys))
    })),
    logMessages: meta.logMessages || []
  });
  console.log(`Retrieved ${signature}: ${meta.innerInstructions?.reduce((n, g) => n + (g.instructions || []).length, 0) || 0} inner instructions`);
}

const output = {
  version: 1,
  mint: MINT,
  requestedSignatures: SIGNATURES,
  retrievedAt: new Date().toISOString(),
  transactions
};
fs.writeFileSync("three-transaction-raw-cpi.json", JSON.stringify(output, null, 2));
console.log(JSON.stringify({
  requested: SIGNATURES.length,
  found: transactions.filter(tx => tx.found).length,
  innerInstructionCounts: transactions.map(tx => ({
    signature: tx.signature,
    count: tx.innerInstructions?.reduce((n, g) => n + g.instructions.length, 0) || 0
  }))
}, null, 2));
