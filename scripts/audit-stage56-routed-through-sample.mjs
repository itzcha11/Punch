import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const CANDIDATES = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const BASE = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-stage56-routed-through-sample.json";
const candidates = JSON.parse(fs.readFileSync(CANDIDATES, "utf8"));
if (candidates.mint !== MINT || candidates.transactions?.length !== 12832) {
  throw new Error("Stage 54 candidate report is incomplete or has the wrong mint");
}
const parsed = new Map();
function load(file, batch = false) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  if (d.version !== 1 || d.mint !== MINT || !Array.isArray(d.transactions)) {
    throw new Error("Invalid parsed evidence: " + file);
  }
  for (const tx of d.transactions) if (tx.signature && (!parsed.has(tx.signature) || batch)) parsed.set(tx.signature, tx);
}
load(BASE);
const batchFiles = fs.readdirSync(".").filter(x =>
  x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")
).sort();
for (const file of batchFiles) load(file, true);

function family(labels) {
  if (labels.some(x => /ExecuteLimitOrder|PlaceTakeOrder|FulfillOrderViaRouteSwap|CloseOrder/i.test(x))) return "limit-order";
  if (labels.some(x => /SwapByDexRouter|SwapTobV3|SwapTobWithReceiver|SwapTobEnhanced/i.test(x))) return "dex-router";
  if (labels.some(x => /MultiHopJupiter|SharedAccountsRoute|RouteV2|RouteWithTokenLedger/i.test(x))) return "jupiter-route";
  if (labels.some(x => /BuyV3|SellV3|Swap2WithDestination|CreateCoinAndBuy/i.test(x))) return "pumpfun-style";
  if (labels.some(x => /BuyExactQuoteIn|BuyExactSolIn|SellV2|SellExactIn/i.test(x))) return "quote-swap-route";
  if (labels.some(x => /FlashPreSwap|FlashPostSwap|FlashSwapStart|FlashSwapFinish/i.test(x))) return "flash-route";
  return "other";
}
function labelDirection(labels) {
  const buy = labels.some(x => /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x));
  const sell = labels.some(x => /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x));
  return buy && sell ? "mixed" : buy ? "buy-labelled" : sell ? "sell-labelled" : "unlabelled";
}

const cohort = candidates.transactions.filter(x =>
  x.classification === "single-owner-routed-through-no-net-delta"
);
if (cohort.length !== 6350) {
  throw new Error("Expected 6,350 single-owner routed-through transactions; got " + cohort.length);
}
const buckets = new Map();
let missingParsed = 0;
for (const c of cohort) {
  const tx = parsed.get(c.signature);
  if (!tx) { missingParsed++; continue; }
  const labels = tx.swapInstructionLabels || [];
  const key = [family(labels), labelDirection(labels)].join("|");
  if (!buckets.has(key)) buckets.set(key, []);
  buckets.get(key).push({ candidate: c, parsed: tx, labels, bucket: key });
}
const keys = [...buckets.keys()].sort();
const selected = [];
let round = 0;
while (selected.length < 40) {
  let added = false;
  for (const key of keys) {
    const rows = buckets.get(key);
    if (rows.length > round && selected.length < 40) {
      selected.push(rows[round]);
      added = true;
    }
  }
  if (!added) break;
  round++;
}
if (selected.length < 20) throw new Error("Insufficient parsed coverage for routed-through sample");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function rpc(method, params) {
  let lastError;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(45000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
      const json = await response.json();
      if (json.error) throw new Error(JSON.stringify(json.error));
      return json.result;
    } catch (error) {
      lastError = error;
      if (attempt < 5) await sleep(Math.min(1000 * 2 ** attempt, 15000));
    }
  }
  throw lastError;
}
function ownerBalances(rows, keys) {
  const result = new Map();
  for (const row of rows || []) {
    if (row.mint !== MINT) continue;
    const owner = row.owner || keys[row.accountIndex] || "unknown";
    const value = BigInt(row.uiTokenAmount?.amount || "0");
    result.set(owner, (result.get(owner) || 0n) + value);
  }
  return result;
}
const samples = [];
for (const pick of selected) {
  const raw = await rpc("getTransaction", [
    pick.candidate.signature,
    { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1 }
  ]);
  if (!raw) {
    samples.push({ signature: pick.candidate.signature, bucket: pick.bucket, error: "not-found" });
    continue;
  }
  const message = raw.transaction?.message || {};
  const accountKeys = (message.accountKeys || []).map(x => typeof x === "string" ? x : x.pubkey);
  const preRows = (raw.meta?.preTokenBalances || []).filter(x => x.mint === MINT);
  const postRows = (raw.meta?.postTokenBalances || []).filter(x => x.mint === MINT);
  const preOwners = ownerBalances(preRows, accountKeys);
  const postOwners = ownerBalances(postRows, accountKeys);
  const allOwners = new Set([...preOwners.keys(), ...postOwners.keys()]);
  const freshOwnerDeltas = [...allOwners].map(owner => ({
    owner,
    deltaRaw: ((postOwners.get(owner) || 0n) - (preOwners.get(owner) || 0n)).toString()
  })).filter(x => x.deltaRaw !== "0");
  const ownerByTokenAccount = new Map([...preRows, ...postRows].map(row => [
    accountKeys[row.accountIndex], row.owner || null
  ]));
  const tokenAccountBalances = new Map();
  for (const row of preRows) {
    const account = accountKeys[row.accountIndex];
    const item = tokenAccountBalances.get(account) || { account, owner: row.owner || null, preRaw: "0", postRaw: "0" };
    item.preRaw = String(row.uiTokenAmount?.amount || "0");
    tokenAccountBalances.set(account, item);
  }
  for (const row of postRows) {
    const account = accountKeys[row.accountIndex];
    const item = tokenAccountBalances.get(account) || { account, owner: row.owner || null, preRaw: "0", postRaw: "0" };
    item.owner = row.owner || item.owner;
    item.postRaw = String(row.uiTokenAmount?.amount || "0");
    tokenAccountBalances.set(account, item);
  }

  const selectedWallet = pick.candidate.ownerCandidates?.[0] || null;
  const walletIndex = selectedWallet ? accountKeys.indexOf(selectedWallet) : -1;
  const walletLamportDelta = walletIndex >= 0
    ? String((raw.meta?.postBalances?.[walletIndex] || 0) - (raw.meta?.preBalances?.[walletIndex] || 0))
    : null;
  const selectedOwnerTokenAccounts = [...tokenAccountBalances.values()].filter(x => x.owner === selectedWallet);
  const selectedOwnerTokenBalance = {
    preRaw: selectedOwnerTokenAccounts.reduce((sum, x) => sum + BigInt(x.preRaw), 0n).toString(),
    postRaw: selectedOwnerTokenAccounts.reduce((sum, x) => sum + BigInt(x.postRaw), 0n).toString(),
    accounts: selectedOwnerTokenAccounts
  };

  const instructions = [];
  const addInstruction = (ix, outerIndex, innerIndex) => {
    const info = ix.parsed?.info || {};
    if (ix.program === "system" && ix.parsed?.type === "transfer") {
      instructions.push({
        kind: "system-transfer", outerIndex, innerIndex,
        source: info.source || null, destination: info.destination || null,
        lamports: String(info.lamports ?? "")
      });
    }
    if (["transfer", "transferChecked"].includes(ix.parsed?.type || "") &&
        (info.mint === MINT || info.tokenAmount?.mint === MINT)) {
      instructions.push({
        kind: "punch-token-transfer", outerIndex, innerIndex,
        authority: info.authority || null,
        source: info.source || null, sourceOwner: ownerByTokenAccount.get(info.source) || null,
        destination: info.destination || null, destinationOwner: ownerByTokenAccount.get(info.destination) || null,
        amountRaw: String(info.tokenAmount?.amount ?? info.amount ?? "")
      });
    }
  };
  (message.instructions || []).forEach((ix, i) => addInstruction(ix, i, null));
  for (const group of raw.meta?.innerInstructions || []) {
    (group.instructions || []).forEach((ix, i) => addInstruction(ix, group.index, i));
  }

  samples.push({
    signature: pick.candidate.signature,
    slot: raw.slot,
    bucket: pick.bucket,
    routeFamily: family(pick.labels),
    instructionLabels: pick.labels,
    labelDirection: labelDirection(pick.labels),
    priorClassification: pick.candidate.classification,
    priorConfidence: pick.candidate.confidence,
    priorDirection: pick.candidate.direction,
    selectedOwner: selectedWallet,
    selectedOwnerInAccountKeys: walletIndex >= 0,
    selectedOwnerLamportDelta: walletLamportDelta,
    selectedOwnerTokenDeltaFromFreshRpc: freshOwnerDeltas.find(x => x.owner === selectedWallet)?.deltaRaw || "0",
    selectedOwnerTokenBalance,
    freshNonzeroPunchOwnerDeltas: freshOwnerDeltas,
    signers: (message.accountKeys || []).filter(x => typeof x === "object" && x.signer).map(x => x.pubkey),
    instructions,
    logMessages: (raw.meta?.logMessages || []).slice(0, 100)
  });
  await sleep(350);
}

const routeCounts = {}, labelDirectionCounts = {};
for (const item of selected) {
  const f = family(item.labels), d = labelDirection(item.labels);
  routeCounts[f] = (routeCounts[f] || 0) + 1;
  labelDirectionCounts[d] = (labelDirectionCounts[d] || 0) + 1;
}
const found = samples.filter(x => !x.error);
const report = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "diagnostic stratified sample of the 6,350 single-owner routed-through/no-net-PUNCH-delta transactions; fresh finalized RPC reads compare token-owner balances, native SOL balance changes, transfer instructions and execution logs; no automatic wallet attribution and no production writes",
  source: {
    candidateReport: CANDIDATES,
    parsedBase: BASE,
    parsedBatchFiles: batchFiles,
    unresolvedCohort: cohort.length,
    missingParsed
  },
  summary: {
    cohortTransactions: cohort.length,
    parsedCohortTransactions: cohort.length - missingParsed,
    availableBuckets: buckets.size,
    selectedSample: selected.length,
    foundOnFinalizedRpc: found.length,
    missingOnFinalizedRpc: samples.length - found.length,
    selectedByRouteFamily: routeCounts,
    selectedByLabelDirection: labelDirectionCounts,
    selectedOwnerPresentInAccountKeys: found.filter(x => x.selectedOwnerInAccountKeys).length,
    selectedOwnerAbsentFromAccountKeys: found.filter(x => !x.selectedOwnerInAccountKeys).length,
    selectedOwnerLamportDeltaAvailable: found.filter(x => x.selectedOwnerLamportDelta !== null).length,
    freshNonzeroOwnerDeltaSampleCount: found.filter(x => x.freshNonzeroPunchOwnerDeltas.length > 0).length
  },
  samples
};
fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2));
console.log("Stage 56 routed-through sample:", JSON.stringify(report.summary, null, 2));
console.log("Wrote", OUTPUT);
