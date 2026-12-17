import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

const INPUT = "trade-attribution-unresolved.json";
const OUTPUT = "trade-attribution-helius-parsed-events-test.json";
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const URL = `https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=${KEY}`;
const source = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (!Array.isArray(source.unresolved) || source.unresolved.length !== 12832) {
  throw new Error(`Expected 12,832 unresolved transactions; found ${source.unresolved?.length}`);
}

// One signature from each evenly spaced position across the entire 12,832-row set.
// Parsed Events charges 10 credits per request, not per signature.
const selected = [];
const used = new Set();
for (let i = 0; i < 100; i++) {
  const sourceIndex = Math.floor(i * source.unresolved.length / 100);
  const item = source.unresolved[sourceIndex];
  if (!item?.signature || used.has(item.signature)) continue;
  used.add(item.signature);
  selected.push({ sourceIndex, signature: item.signature, priorReason: item.reason || null });
}
if (selected.length !== 100) throw new Error(`Expected 100 unique signatures; selected ${selected.length}`);

const response = await fetch(URL, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ transactions: selected.map(x => x.signature) }),
  signal: AbortSignal.timeout(60000)
});
if (!response.ok) {
  const detail = (await response.text()).slice(0, 1000);
  throw new Error(`Helius Parsed Events HTTP ${response.status}: ${detail}`);
}
const payload = await response.json();
const returned = Array.isArray(payload) ? payload :
  Array.isArray(payload.data) ? payload.data :
  Array.isArray(payload.transactions) ? payload.transactions : null;
if (!returned) throw new Error(`Unexpected response shape: ${JSON.stringify(Object.keys(payload || {}))}`);

const resultBySignature = new Map(returned.filter(x => x?.signature).map(x => [x.signature, x]));
const transactions = selected.map(item => {
  const wrapper = resultBySignature.get(item.signature) || null;
  const tx = wrapper?.parsed || {};
  const summary = tx.summary || {};
  const parsedData = summary.parsedData || {};
  const description = summary.description || "";
  const actor = description.match(/^([1-9A-HJ-NP-Za-km-z]{32,44}) swapped /)?.[1] || null;
  const instructions = tx.instructions || [];
  const actorRoles = instructions.flatMap(ix =>
    (ix.decoded?.accounts || [])
      .filter(account => account.pubkey === actor)
      .map(account => ({
        programName: ix.programName || null,
        instructionName: ix.instructionName || null,
        role: account.name || null,
        isSigner: !!account.isSigner
      }))
  );
  const dexRoles = actorRoles.filter(role =>
    !["token", "token_2022", "associated_token_account", "system", "compute_budget"].includes(role.programName)
  );
  const mentionsMint = description.includes(MINT) ||
    parsedData.input_mint === MINT || parsedData.output_mint === MINT;
  let direction = "unknown";
  if (parsedData.input_mint === MINT) direction = "sell";
  else if (parsedData.output_mint === MINT) direction = "buy";
  else if (description.includes(MINT)) {
    const mintAt = description.indexOf(MINT);
    direction = mintAt < description.indexOf(" for ") ? "sell" : "buy";
  }
  return {
    ...item,
    parserStatus: wrapper?.parserStatus || null,
    transactionStatus: tx.transactionStatus || null,
    feePayer: tx.feePayer || null,
    summaryType: summary.type || null,
    description,
    protocol: parsedData.protocol || null,
    inputMint: parsedData.input_mint || null,
    outputMint: parsedData.output_mint || null,
    direction: mentionsMint ? direction : "not-punch-summary",
    actor,
    actorRoles,
    dexRoles,
    instructionCount: instructions.length,
    tokenTransfers: (tx.tokenTransfers || []).filter(transfer => transfer.mint === MINT)
  };
});

const counts = {
  requested: selected.length,
  returned: returned.length,
  missing: selected.length - returned.length,
  parserOk: transactions.filter(x => x.parserStatus === "OK").length,
  transactionOk: transactions.filter(x => x.transactionStatus === "OK").length,
  summariesMentioningPunch: transactions.filter(x => x.direction !== "not-punch-summary" && x.direction !== "unknown").length,
  actorIdentified: transactions.filter(x => x.actor).length,
  actorHasDexRole: transactions.filter(x => x.actor && x.dexRoles.length).length,
  actorHasExplicitUserRole: transactions.filter(x =>
    x.dexRoles.some(role => ["user", "user_transfer_authority", "user_token_authority", "user_source_owner"].includes(role.role))
  ).length,
  buys: transactions.filter(x => x.direction === "buy").length,
  sells: transactions.filter(x => x.direction === "sell").length,
  unknownDirection: transactions.filter(x => x.direction === "unknown" || x.direction === "not-punch-summary").length
};

const output = {
  version: 2,
  createdAt: new Date().toISOString(),
  source: INPUT,
  sampling: "100 evenly spaced signatures across all 12,832 unresolved transactions",
  cost: { heliusCredits: 10, requestCount: 1 },
  counts,
  transactions
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Helius Parsed Events 100-row test:", JSON.stringify(counts));
console.log("Wrote", OUTPUT);
