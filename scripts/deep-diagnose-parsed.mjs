import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const INPUT = "trade-attribution-unresolved.json";
const OUTPUT = "trade-attribution-parsed-diagnostics.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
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
const unresolved = source.unresolved || [];
const selected = new Map();
function add(item, category) {
  if (item?.signature && !selected.has(item.signature)) selected.set(item.signature, { ...item, category });
}

// Select broad stratified coverage, plus at least one example from every instruction family.
const families = new Map();
for (const item of unresolved) {
  const names = [...new Set((item.instructions || []).map(line =>
    line.match(/Instruction:\s*([A-Za-z0-9_]+)/i)?.[1])
    .filter(name => name && /swap|buy|sell|route|order/i.test(name)))];
  for (const name of names) {
    if (!families.has(name)) families.set(name, []);
    families.get(name).push(item);
  }
}
for (const [name, items] of families) {
  for (const item of items.slice(0, 4)) add(item, `family:${name}`);
}
const stride = Math.max(1, Math.floor(unresolved.length / 100));
for (let i = 0; i < unresolved.length; i += stride) add(unresolved[i], "stratified");
const cap = 300;
const candidates = [...selected.values()].slice(0, cap);

function compactIx(ix, keys) {
  const parsed = ix.parsed || null;
  return {
    program: ix.program || (Number.isInteger(ix.programIdIndex) ? keys[ix.programIdIndex]?.pubkey : null),
    programId: ix.programId || null,
    programIdIndex: ix.programIdIndex ?? null,
    accounts: (ix.accounts || []).map(a => typeof a === "number" ? keys[a]?.pubkey || `index:${a}` : a),
    parsed: parsed ? { type: parsed.type || null, info: parsed.info || null } : null,
    data: ix.data || null
  };
}

const transactions = [];
for (let i = 0; i < candidates.length; i++) {
  const item = candidates[i];
  const tx = await rpc("getTransaction", [item.signature, {
    encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1
  }]);
  if (!tx) {
    transactions.push({ signature: item.signature, category: item.category, error: "transaction-not-found" });
  } else {
    const message = tx.transaction?.message || {};
    const keys = (message.accountKeys || []).map((key, index) => ({
      index,
      pubkey: typeof key === "string" ? key : key?.pubkey || null,
      signer: typeof key === "object" ? !!key.signer : null,
      writable: typeof key === "object" ? !!key.writable : null
    }));
    const balances = entries => (entries || []).filter(e => e.mint === MINT).map(e => ({
      accountIndex: e.accountIndex,
      account: keys[e.accountIndex]?.pubkey || null,
      owner: e.owner || null,
      amount: e.uiTokenAmount?.amount || "0",
      decimals: e.uiTokenAmount?.decimals ?? null
    }));
    const pre = balances(tx.meta?.preTokenBalances);
    const post = balances(tx.meta?.postTokenBalances);
    const before = new Map(pre.map(x => [x.owner, BigInt(x.amount)]));
    const after = new Map(post.map(x => [x.owner, BigInt(x.amount)]));
    const ownerDeltas = [...new Set([...before.keys(), ...after.keys()])]
      .map(owner => ({ owner, deltaRaw: ((after.get(owner) || 0n) - (before.get(owner) || 0n)).toString() }))
      .filter(x => x.deltaRaw !== "0");
    transactions.push({
      signature: item.signature,
      category: item.category,
      reason: item.reason || null,
      slot: tx.slot,
      blockTime: tx.blockTime,
      signers: keys.filter(x => x.signer).map(x => x.pubkey),
      accountKeys: keys,
      prePunchBalances: pre,
      postPunchBalances: post,
      ownerDeltas,
      instructions: (message.instructions || []).map(ix => compactIx(ix, keys)),
      innerInstructions: (tx.meta?.innerInstructions || []).map(group => ({
        index: group.index,
        instructions: (group.instructions || []).map(ix => compactIx(ix, keys))
      })),
      swapInstructionLabels: [...new Set((tx.meta?.logMessages || []).map(line =>
      line.match(/Program log: Instruction:\s*([A-Za-z0-9_]+)/i)?.[1])
      .filter(name => name && /swap|buy|sell|route|order/i.test(name)))],
    logMessages: (tx.meta?.logMessages || []).filter(line => /Instruction:|Program .* invoke|Program .* success|Program .* failed/i.test(line))
    });
  }
  if ((i + 1) % 10 === 0) console.log(`Parsed inspected ${i + 1}/${candidates.length}`);
  await sleep(350);
}

const familyCoverage = {};
for (const item of candidates) {
  const family = String(item.category).replace(/^family:/, "");
  familyCoverage[family] = (familyCoverage[family] || 0) + 1;
}
const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  source: { transactions: source.scan?.transactions, swaps: source.scan?.swaps, unresolved: unresolved.length },
  selected: candidates.length,
  found: transactions.filter(x => !x.error).length,
  missing: transactions.filter(x => x.error).length,
  familyCoverage,
  transactions
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Parsed diagnostic summary:", JSON.stringify({
  selected: output.selected, found: output.found, missing: output.missing,
  instructionFamilies: families.size, output: OUTPUT
}));
