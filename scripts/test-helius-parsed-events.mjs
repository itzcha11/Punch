import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

const INPUT = "trade-attribution-parsed-batch-00000.json";
const OUTPUT = "trade-attribution-helius-parsed-events-test.json";
const URL = `https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=${KEY}`;
const source = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (!Array.isArray(source.transactions) || source.transactions.length < 20) {
  throw new Error("Expected the existing 275-transaction diagnostic batch");
}

// Pick one example from each available instruction family, then fill to 25.
// This is one Parsed Events request, so it costs 10 Helius credits.
const selected = [];
const seenCategories = new Set();
const seenSignatures = new Set();
for (const tx of source.transactions) {
  const category = (tx.swapInstructionLabels || []).join("+") || tx.reason || "uncategorized";
  if (!tx.signature || seenSignatures.has(tx.signature) || seenCategories.has(category)) continue;
  selected.push({ signature: tx.signature, category });
  seenSignatures.add(tx.signature);
  seenCategories.add(category);
  if (selected.length === 25) break;
}
if (selected.length < 20) throw new Error(`Only selected ${selected.length} unique examples`);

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
if (!returned) {
  throw new Error(`Unexpected Parsed Events response shape: ${JSON.stringify(Object.keys(payload || {}))}`);
}

const resultBySignature = new Map(returned.filter(x => x?.signature).map(x => [x.signature, x]));
const joined = selected.map(item => ({
  ...item,
  parsed: resultBySignature.get(item.signature) || null
}));
const instructionNames = new Set();
for (const item of joined) {
  for (const ix of item.parsed?.instructions || []) {
    if (ix.instructionName || ix.name) instructionNames.add(ix.instructionName || ix.name);
  }
}

const output = {
  version: 1,
  createdAt: new Date().toISOString(),
  source: INPUT,
  cost: { heliusCredits: 10, requestCount: 1 },
  requested: selected.length,
  returned: returned.length,
  missing: joined.filter(x => !x.parsed).map(x => x.signature),
  instructionNames: [...instructionNames].sort(),
  transactions: joined
};
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Helius Parsed Events sample:", JSON.stringify({
  requested: output.requested,
  returned: output.returned,
  missing: output.missing.length,
  uniqueInstructionNames: instructionNames.size,
  output: OUTPUT
}));
