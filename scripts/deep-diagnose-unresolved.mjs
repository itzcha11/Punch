import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const INPUT = "trade-attribution-unresolved.json";
const OUTPUT = "trade-attribution-deep-diagnostics.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const TARGET_WALLETS = [
  "E8uYJiCPw3JTLNMhvcgxsFRRwY4xzuSAA362fsZ9ZoSd",
  "D4DkgrQWS1VUR3zLTVru29jci9a7athR3MuVQRmQfM9R",
  "BpzfJ3r2agNs1gKmfLJnBsXbHycmwdJzQbFGuSjP7Vns"
];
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
const source = JSON.parse(fs.readFileSync(INPUT, "utf8"));
const all = source.unresolved || [];
const selected = new Map();
function add(item, category) {
  if (item?.signature && !selected.has(item.signature)) selected.set(item.signature, { ...item, category });
}
// Include transactions touching the previously reported wallets.
for (const item of all) {
  if ((item.changedOwners || []).some(x => TARGET_WALLETS.includes(x.wallet))) add(item, "target-wallet");
}
// Stratified examples across the entire unresolved list, not just the first page.
const stride = Math.max(1, Math.floor(all.length / 120));
for (let i = 0; i < all.length; i += stride) add(all[i], "stratified-sample");
// Ensure representative examples from the common instruction families.
for (const pattern of [/RouteV2/i, /SwapByDexRouter/i, /BuyExact/i, /SellV3/i, /SwapV2/i, /Swap2WithDestination/i]) {
  const item = all.find(x => (x.instructions || []).some(line => pattern.test(line)));
  if (item) add(item, "instruction-family");
}
// Include no-owner edge cases.
for (const item of all.filter(x => !x.changedOwners?.length).slice(0, 10)) add(item, "no-owner-edge-case");
const transactions = [];
let count = 0;
for (const [signature, context] of selected) {
  const tx = await rpc("getTransaction", [signature, {
    encoding: "json", commitment: "finalized", maxSupportedTransactionVersion: 1
  }]);
  if (!tx) {
    transactions.push({ signature, category: context.category, error: "transaction-not-found" });
  } else {
    const message = tx.transaction?.message || {};
    const keys = message.accountKeys || [];
    const required = Number(message.header?.numRequiredSignatures || 0);
    const accountKeys = keys.map((key, index) => ({
      index, pubkey: typeof key === "string" ? key : key?.pubkey || null,
      signer: index < required, writable: typeof key === "object" ? key?.writable ?? null : null
    }));
    const balances = entries => (entries || []).filter(e => e.mint === MINT).map(e => ({
      accountIndex: e.accountIndex, owner: e.owner || null,
      amount: e.uiTokenAmount?.amount || "0", decimals: e.uiTokenAmount?.decimals ?? null
    }));
    const decodeIx = ix => ({
      programIdIndex: ix.programIdIndex, accounts: ix.accounts || [], data: ix.data || "",
      parsed: ix.parsed || null
    });
    transactions.push({
      signature, category: context.category, slot: tx.slot, blockTime: tx.blockTime,
      error: tx.meta?.err || null,
      signers: accountKeys.filter(x => x.signer).map(x => x.pubkey),
      accountKeys,
      prePunchBalances: balances(tx.meta?.preTokenBalances),
      postPunchBalances: balances(tx.meta?.postTokenBalances),
      instructions: (message.instructions || []).map(decodeIx),
      innerInstructions: (tx.meta?.innerInstructions || []).map(group => ({
        index: group.index, instructions: (group.instructions || []).map(decodeIx)
      })),
      logMessages: (tx.meta?.logMessages || []).filter(line => /Instruction:|Program .* invoke|Program .* success|Program .* failed/i.test(line))
    });
  }
  count++;
  if (count % 10 === 0) console.log(`Deep inspected ${count}/${selected.size}`);
  await sleep(350);
}
const output = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  source: { transactions: source.scan?.transactions, swaps: source.scan?.swaps, unresolved: all.length },
  selected: selected.size,
  found: transactions.filter(x => !x.error).length,
  missing: transactions.filter(x => x.error).length,
  transactions
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Deep diagnostic summary:", JSON.stringify({
  selected: output.selected, found: output.found, missing: output.missing,
  targetWalletSamples: transactions.filter(x => x.category === "target-wallet").length,
  output: OUTPUT
}));
