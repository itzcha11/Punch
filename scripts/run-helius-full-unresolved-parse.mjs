import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

const INPUT = "trade-attribution-unresolved.json";
const OUTPUT = "trade-attribution-helius-parsed-events-full.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const BATCH_SIZE = 100;
const DELAY_MS = 400;
const URL = `https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=${KEY}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const source = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (source.version !== 1 || source.mint !== MINT || !Array.isArray(source.unresolved) ||
    source.unresolved.length !== 12832) {
  throw new Error("Unresolved source validation failed; expected exactly 12,832 PUNCH rows");
}

async function parseBatch(items, batchNumber) {
  let lastError;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transactions: items.map(item => item.signature) }),
        signal: AbortSignal.timeout(60000)
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 700);
        lastError = new Error(`HTTP ${response.status}: ${detail}`);
        if (response.status !== 429 && response.status < 500) throw lastError;
      } else {
        const payload = await response.json();
        const data = Array.isArray(payload) ? payload :
          Array.isArray(payload.data) ? payload.data :
          Array.isArray(payload.transactions) ? payload.transactions : null;
        if (!data) throw new Error(`Unexpected response shape in batch ${batchNumber}`);
        return data;
      }
    } catch (error) {
      lastError = error;
      if (attempt === 6) break;
    }
    if (attempt < 6) await sleep(Math.min(1000 * (2 ** attempt), 20000));
  }
  throw new Error(`Parsed Events batch ${batchNumber} failed: ${lastError?.message || "unknown error"}`);
}

const excludedPrograms = new Set([
  "token", "token_2022", "associated_token_account", "system",
  "compute_budget", "memo", "address_lookup_table"
]);
const transactions = [];
let missing = 0;
let parserErrors = 0;

for (let start = 0; start < source.unresolved.length; start += BATCH_SIZE) {
  const items = source.unresolved.slice(start, start + BATCH_SIZE).map((item, offset) => ({
    sourceIndex: start + offset,
    signature: item.signature,
    priorReason: item.reason || null,
    priorChangedOwners: item.changedOwners || [],
    priorSigners: item.signers || []
  }));
  const returned = await parseBatch(items, Math.floor(start / BATCH_SIZE) + 1);
  const bySignature = new Map(returned.filter(tx => tx?.signature).map(tx => [tx.signature, tx]));

  for (const item of items) {
    const wrapper = bySignature.get(item.signature) || null;
    if (!wrapper) missing++;
    if (wrapper && wrapper.parserStatus !== "OK") parserErrors++;
    const tx = wrapper?.parsed || {};
    const summary = tx.summary || {};
    const parsedData = summary.parsedData || {};
    const description = summary.description || "";
    const actor = description.match(/^([1-9A-HJ-NP-Za-km-z]{32,44}) swapped /)?.[1] || null;
    const instructions = tx.instructions || [];
    const dexInstructions = instructions
      .filter(ix => ix.decoded?.accounts?.length && !excludedPrograms.has(ix.programName))
      .map(ix => ({
        programId: ix.programId || null,
        programName: ix.programName || null,
        instructionName: ix.instructionName || null,
        accounts: ix.decoded.accounts.map(account => ({
          name: account.name || null,
          pubkey: account.pubkey || null,
          isSigner: !!account.isSigner,
          isWritable: !!account.isWritable
        }))
      }));
    const actorRoles = dexInstructions.flatMap(ix =>
      ix.accounts.filter(account => account.pubkey === actor).map(account => ({
        programName: ix.programName,
        instructionName: ix.instructionName,
        role: account.name,
        isSigner: account.isSigner
      }))
    );
    const targetTransfers = (tx.tokenTransfers || [])
      .filter(transfer => transfer.mint === MINT)
      .map(transfer => ({
        fromUserAccount: transfer.fromUserAccount || null,
        toUserAccount: transfer.toUserAccount || null,
        fromTokenAccount: transfer.fromTokenAccount || null,
        toTokenAccount: transfer.toTokenAccount || null,
        rawTokenAmount: String(transfer.rawTokenAmount ?? ""),
        decimals: transfer.decimals ?? null
      }));
    transactions.push({
      ...item,
      parserStatus: wrapper?.parserStatus || null,
      transactionStatus: tx.transactionStatus || null,
      feePayer: tx.feePayer || null,
      summaryType: summary.type || null,
      summaryDescription: description,
      protocol: parsedData.protocol || null,
      inputMint: parsedData.input_mint || null,
      outputMint: parsedData.output_mint || null,
      inputAmount: parsedData.in_amount || null,
      outputAmount: parsedData.actual_out_amount || null,
      actor,
      actorRoles,
      dexInstructions,
      targetTransfers,
      instructionCount: instructions.length
    });
  }

  if ((Math.floor(start / BATCH_SIZE) + 1) % 10 === 0 || start + BATCH_SIZE >= source.unresolved.length) {
    console.log("Parsed Events progress:", JSON.stringify({
      completed: transactions.length,
      total: source.unresolved.length,
      requests: Math.ceil(transactions.length / BATCH_SIZE),
      missing,
      parserErrors
    }));
  }
  await sleep(DELAY_MS);
}

const counts = {
  expected: source.unresolved.length,
  returned: transactions.filter(tx => tx.parserStatus !== null).length,
  missing,
  parserErrors,
  parsedOk: transactions.filter(tx => tx.parserStatus === "OK").length,
  transactionOk: transactions.filter(tx => tx.transactionStatus === "OK").length,
  actorIdentified: transactions.filter(tx => tx.actor).length,
  actorHasDexRole: transactions.filter(tx => tx.actor && tx.actorRoles.length).length,
  actorHasExplicitUserRole: transactions.filter(tx =>
    tx.actorRoles.some(role => ["user", "user_transfer_authority", "user_token_authority", "user_source_owner"].includes(role.role))
  ).length,
  targetMintTransfers: transactions.filter(tx => tx.targetTransfers.length).length
};
const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  source: INPUT,
  method: "Helius Parsed Events API, 100 signatures per request, preserving named DEX account roles and PUNCH token transfers",
  cost: { requestCount: Math.ceil(source.unresolved.length / BATCH_SIZE), credits: Math.ceil(source.unresolved.length / BATCH_SIZE) * 10 },
  counts,
  transactions
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("FULL HELIUS PARSED EVENTS COMPLETE:", JSON.stringify(counts));
console.log("Estimated Helius credits used:", output.cost.credits);
console.log("Wrote", OUTPUT);
if (missing || parserErrors) throw new Error("Full Parsed Events capture completed with missing or parser-error rows; inspect evidence before attribution");
