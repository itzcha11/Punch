import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const INPUT = "trade-attribution.json";
const OUTPUT = "trade-attribution-diagnostics.json";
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
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params
        }),
        signal: AbortSignal.timeout(30000)
      });
      if (response.ok) {
        const data = await response.json();
        if (data.error) throw new Error(JSON.stringify(data.error));
        return data.result;
      }
      lastError = new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 250)}`);
      if (response.status !== 429 && response.status < 500) throw lastError;
    } catch (error) {
      lastError = error;
    }
    if (attempt < 5) await sleep(Math.min(1000 * 2 ** attempt, 15000));
  }
  throw lastError || new Error("Helius RPC request failed");
}

const source = JSON.parse(fs.readFileSync(INPUT, "utf8"));
const selected = new Map();

for (const item of source.scan?.unresolved || []) {
  if (item.signature) selected.set(item.signature, { category: "unresolved-sample", reason: item.reason });
}

for (const wallet of TARGET_WALLETS) {
  const record = source.wallets?.[wallet];
  if (!record) continue;
  for (const event of (record.sellEvents || []).slice(0, 5)) {
    if (event.signature) selected.set(event.signature, { category: "known-wallet-sell", wallet });
  }
}

const transactions = [];
let count = 0;
for (const [signature, context] of selected) {
  count++;
  const tx = await rpc("getTransaction", [
    signature,
    {
      encoding: "json",
      commitment: "finalized",
      maxSupportedTransactionVersion: 1
    }
  ]);

  if (!tx) {
    transactions.push({ signature, context, error: "transaction-not-found" });
  } else {
    const message = tx.transaction?.message || {};
    const keys = message.accountKeys || [];
    const required = Number(message.header?.numRequiredSignatures || 0);
    const accountKeys = keys.map((key, index) => ({
      index,
      pubkey: typeof key === "string" ? key : key?.pubkey || null,
      signer: index < required
    }));
    const tokenBalances = entries => (entries || [])
      .filter(entry => entry.mint === MINT)
      .map(entry => ({
        accountIndex: entry.accountIndex,
        mint: entry.mint,
        owner: entry.owner || null,
        programId: entry.programId || null,
        amount: entry.uiTokenAmount?.amount || "0",
        decimals: entry.uiTokenAmount?.decimals ?? null
      }));

    transactions.push({
      signature,
      context,
      slot: tx.slot,
      blockTime: tx.blockTime,
      error: tx.meta?.err || null,
      signers: accountKeys.filter(key => key.signer).map(key => key.pubkey),
      accountKeys,
      prePunchBalances: tokenBalances(tx.meta?.preTokenBalances),
      postPunchBalances: tokenBalances(tx.meta?.postTokenBalances),
      instructions: (message.instructions || []).map(ix => ({
        programIdIndex: ix.programIdIndex,
        accounts: ix.accounts || [],
        data: ix.data || ""
      })),
      innerInstructions: (tx.meta?.innerInstructions || []).map(group => ({
        index: group.index,
        instructions: (group.instructions || []).map(ix => ({
          programIdIndex: ix.programIdIndex,
          accounts: ix.accounts || [],
          data: ix.data || ""
        }))
      })),
      logMessages: (tx.meta?.logMessages || []).filter(line =>
        /Instruction:|Program .* invoke|Program .* success|Program .* failed/i.test(line)
      )
    });
  }

  if (count % 10 === 0) console.log(`Inspected ${count}/${selected.size} transactions`);
  await sleep(350);
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  sourceScan: {
    transactions: source.scan?.transactions,
    swapTransactions: source.scan?.swapTransactions,
    attributedTransactions: source.scan?.attributedTransactions,
    unresolvedTransactions: source.scan?.unresolvedTransactions
  },
  inspected: transactions.length,
  transactions
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Saved transaction diagnostics:", JSON.stringify({
  inspected: output.inspected,
  found: transactions.filter(tx => !tx.error).length,
  missing: transactions.filter(tx => tx.error).length,
  output: OUTPUT
}));
