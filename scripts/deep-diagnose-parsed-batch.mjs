import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const INPUT = "trade-attribution-unresolved.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const START = Math.max(0, Number(process.env.DIAGNOSTIC_START_INDEX || 275));
const SIZE = Math.min(1000, Math.max(1, Number(process.env.DIAGNOSTIC_BATCH_SIZE || 500)));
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
if (source.version !== 1 || source.mint !== MINT || !Array.isArray(source.unresolved)) {
  throw new Error("Unresolved capture file version, mint, or data shape mismatch");
}
const candidates = source.unresolved.slice(START, START + SIZE);
if (!candidates.length) throw new Error(`No unresolved items at index ${START}`);

function compactIx(ix, keys) {
  return {
    program: ix.program || (Number.isInteger(ix.programIdIndex) ? keys[ix.programIdIndex]?.pubkey : null),
    programId: ix.programId || null,
    accounts: (ix.accounts || []).map(a => typeof a === "number" ? keys[a]?.pubkey || `index:${a}` : a),
    parsed: ix.parsed ? { type: ix.parsed.type || null, info: ix.parsed.info || null } : null,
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
    transactions.push({ signature: item.signature, reason: item.reason || null, error: "transaction-not-found" });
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
    const ownerByAccount = new Map([...pre, ...post].map(balance => [balance.account, balance.owner]));
    const allInstructions = [
      ...(message.instructions || []),
      ...(tx.meta?.innerInstructions || []).flatMap(group => group.instructions || [])
    ];
    const punchTransfers = allInstructions.flatMap(ix => {
      const info = ix.parsed?.info;
      if (!info || info.mint !== MINT || !["transfer", "transferChecked"].includes(ix.parsed.type)) return [];
      return [{
        type: ix.parsed.type,
        authority: info.authority || null,
        source: info.source || null,
        sourceOwner: ownerByAccount.get(info.source) || null,
        destination: info.destination || null,
        destinationOwner: ownerByAccount.get(info.destination) || null,
        amountRaw: info.tokenAmount?.amount || (info.amount != null ? String(info.amount) : null),
        decimals: info.tokenAmount?.decimals ?? null
      }];
    });
    const feeLamports = BigInt(tx.meta?.fee || 0);
    const preLamports = tx.meta?.preBalances || [];
    const postLamports = tx.meta?.postBalances || [];
    const lamportDeltas = keys.map(key => {
      const delta = BigInt(postLamports[key.index] ?? 0) - BigInt(preLamports[key.index] ?? 0);
      const feeAdjusted = delta + (key.index === 0 ? feeLamports : 0n);
      return {
        account: key.pubkey,
        signer: key.signer,
        feePayer: key.index === 0,
        deltaLamports: delta.toString(),
        feeAdjustedDeltaLamports: feeAdjusted.toString()
      };
    }).filter(entry => entry.deltaLamports !== "0");
    transactions.push({
      signature: item.signature,
      reason: item.reason || null,
      slot: tx.slot,
      blockTime: tx.blockTime,
      signers: keys.filter(x => x.signer).map(x => x.pubkey),
      accountKeys: keys,
      prePunchBalances: pre,
      postPunchBalances: post,
      ownerDeltas,
      feeLamports: feeLamports.toString(),
      lamportDeltas,
      punchTransfers,
      instructions: (message.instructions || []).map(ix => compactIx(ix, keys)),
      innerInstructions: (tx.meta?.innerInstructions || []).map(group => ({
        index: group.index,
        instructions: (group.instructions || []).map(ix => compactIx(ix, keys))
      })),
      swapInstructionLabels: [...new Set((tx.meta?.logMessages || []).map(line =>
        line.match(/Program log: Instruction:\s*([A-Za-z0-9_]+)/i)?.[1]
      ).filter(name => name && /swap|buy|sell|route|order/i.test(name)))],
      logMessages: (tx.meta?.logMessages || []).filter(line =>
        /Instruction:|Program .* invoke|Program .* success|Program .* failed/i.test(line)
      )
    });
  }
  if ((i + 1) % 25 === 0) console.log(`Parsed batch ${START}: ${i + 1}/${candidates.length}`);
  await sleep(350);
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  source: { totalUnresolved: source.unresolved.length, startIndex: START, requested: candidates.length },
  selected: candidates.length,
  found: transactions.filter(x => !x.error).length,
  missing: transactions.filter(x => x.error).length,
  transactions
};
const path = `trade-attribution-parsed-batch-${String(START).padStart(5, "0")}.json`;
fs.writeFileSync(path, JSON.stringify(output));
console.log("Parsed batch summary:", JSON.stringify({
  startIndex: START, selected: output.selected, found: output.found, missing: output.missing, output: path
}));
