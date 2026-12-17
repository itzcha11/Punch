import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage69-program-scoped-swap-audit.json";
const PUMPSWAP = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const PUMPFUN = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) {
  throw new Error("Stage 54 input is incomplete or belongs to another mint");
}

const parsed = new Map();
const batchFiles = fs.readdirSync(".")
  .filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json"))
  .sort();
for (const file of batchFiles) {
  const batch = JSON.parse(fs.readFileSync(file, "utf8"));
  if (batch.version !== 1 || batch.mint !== MINT || !Array.isArray(batch.transactions)) {
    throw new Error("Invalid parsed batch: " + file);
  }
  for (const tx of batch.transactions) {
    if (!tx.signature) continue;
    if (parsed.has(tx.signature)) throw new Error("Duplicate parsed signature: " + tx.signature);
    parsed.set(tx.signature, { tx, file });
  }
}

function scopedInstructions(logs) {
  const stack = [];
  const result = [];
  for (const line of logs || []) {
    const invoke = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]/);
    if (invoke) {
      const depth = Number(invoke[2]);
      stack.length = Math.max(0, depth - 1);
      stack[depth - 1] = invoke[1];
      continue;
    }
    const instruction = line.match(/^Program log: Instruction:\s*([A-Za-z0-9_]+)/i);
    if (instruction) {
      result.push({ programId: stack[stack.length - 1] || null, name: instruction[1], log: line });
      continue;
    }
    const ended = line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);
    if (ended) {
      const index = stack.lastIndexOf(ended[1]);
      if (index >= 0) stack.length = index;
    }
  }
  return result;
}

const candidates = report.transactions.filter(tx =>
  tx.classification === "single-wallet-opposite-program-or-pda" &&
  tx.confidence === "high" && tx.suggestedWallet &&
  (tx.direction === "buy" || tx.direction === "sell")
);
if (candidates.length !== 1122) throw new Error("Expected 1,122 high-confidence candidates");

const counts = {
  candidates: candidates.length,
  parsedFound: 0,
  parsedMissing: 0,
  withPumpSwapBuy: 0,
  withPumpSwapSell: 0,
  withPumpFunBuy: 0,
  withPumpFunSell: 0,
  withBothPumpSwapBuyAndSell: 0,
  withMultipleSwapFamilies: 0,
  candidateReceivesPunchDirectly: 0,
  candidateSendsPunchDirectly: 0,
  pumpSwapSellWithPositiveCandidatePunchDelta: 0,
  pumpSwapBuyWithNegativeCandidatePunchDelta: 0,
  pumpFunSellWithPositiveCandidatePunchDelta: 0,
  pumpFunBuyWithNegativeCandidatePunchDelta: 0,
  noRecognisedPumpSwapOrPumpFunBuySell: 0
};
const labelCounts = {};
const programLabelCounts = {};
const rows = [];
const examples = [];

for (const candidate of candidates) {
  const found = parsed.get(candidate.signature);
  if (!found) {
    counts.parsedMissing++;
    continue;
  }
  counts.parsedFound++;
  const tx = found.tx;
  const labels = scopedInstructions(tx.logMessages || []);
  const pumpSwap = labels.filter(x => x.programId === PUMPSWAP);
  const pumpFun = labels.filter(x => x.programId === PUMPFUN);
  const isBuy = name => /^(Buy|BuyV2|BuyExactQuoteIn|BuyExactQuoteInV2|BuyExactSolIn)$/i.test(name);
  const isSell = name => /^(Sell|SellV2|SellExactQuoteIn|SellExactSolIn)$/i.test(name);
  const psBuy = pumpSwap.filter(x => isBuy(x.name));
  const psSell = pumpSwap.filter(x => isSell(x.name));
  const pfBuy = pumpFun.filter(x => isBuy(x.name));
  const pfSell = pumpFun.filter(x => isSell(x.name));
  if (psBuy.length) counts.withPumpSwapBuy++;
  if (psSell.length) counts.withPumpSwapSell++;
  if (pfBuy.length) counts.withPumpFunBuy++;
  if (pfSell.length) counts.withPumpFunSell++;
  if (psBuy.length && psSell.length) counts.withBothPumpSwapBuyAndSell++;
  const families = [psBuy.length || psSell.length, pfBuy.length || pfSell.length].filter(Boolean).length;
  if (families > 1) counts.withMultipleSwapFamilies++;

  for (const item of labels) {
    const key = item.programId + ":" + item.name;
    programLabelCounts[key] = (programLabelCounts[key] || 0) + 1;
    labelCounts[item.name] = (labelCounts[item.name] || 0) + 1;
  }

  const wallet = candidate.suggestedWallet;
  const delta = BigInt((candidate.participantEvidence || []).find(x => x.wallet === wallet)?.deltaRaw || "0");
  const receives = (tx.punchTransfers || []).filter(x => x.destinationOwner === wallet);
  const sends = (tx.punchTransfers || []).filter(x => x.sourceOwner === wallet);
  if (receives.length) counts.candidateReceivesPunchDirectly++;
  if (sends.length) counts.candidateSendsPunchDirectly++;
  if (psSell.length && delta > 0n) counts.pumpSwapSellWithPositiveCandidatePunchDelta++;
  if (psBuy.length && delta < 0n) counts.pumpSwapBuyWithNegativeCandidatePunchDelta++;
  if (pfSell.length && delta > 0n) counts.pumpFunSellWithPositiveCandidatePunchDelta++;
  if (pfBuy.length && delta < 0n) counts.pumpFunBuyWithNegativeCandidatePunchDelta++;
  if (!psBuy.length && !psSell.length && !pfBuy.length && !pfSell.length) counts.noRecognisedPumpSwapOrPumpFunBuySell++;

  const row = {
    signature: candidate.signature,
    wallet,
    candidatePunchDirection: candidate.direction,
    candidatePunchDeltaRaw: delta.toString(),
    candidateReceivesPunchDirectly: receives.length > 0,
    candidateSendsPunchDirectly: sends.length > 0,
    pumpSwapInstructions: pumpSwap,
    pumpFunInstructions: pumpFun,
    otherProgramSwapLabels: labels.filter(x =>
      x.programId !== PUMPSWAP && x.programId !== PUMPFUN &&
      /swap|buy|sell|route|order/i.test(x.name)
    ),
    punchTransfers: (tx.punchTransfers || []).filter(x =>
      x.sourceOwner === wallet || x.destinationOwner === wallet
    ),
    parsedEvidenceFile: found.file
  };
  rows.push(row);
  if (examples.length < 150 && (
    (psSell.length && delta > 0n) ||
    (psBuy.length && delta < 0n) ||
    (pfSell.length && delta > 0n) ||
    (pfBuy.length && delta < 0n)
  )) examples.push(row);
}

const output = {
  version: 1,
  mint: MINT,
  createdAt: new Date().toISOString(),
  scope: "Program-scoped instruction audit of all 1,122 Stage 54 high-confidence candidates. Reconstructs the invoking program for each instruction label from finalized transaction logs, then compares explicit PumpSwap/Pump.fun buy/sell instructions with the candidate wallet's PUNCH balance-delta direction and direct PUNCH transfer edges. This detects transactions containing multiple economic operations; it does not assume any instruction label alone proves the candidate wallet is the trader. No production writes.",
  method: "Use Program invoke depth and Program log Instruction entries to associate each instruction name with its actual program ID. Distinguish PumpSwap from Pump.fun and retain all nested operations. Compare program-specific buy/sell labels with the unique candidate owner's signed PUNCH delta; preserve apparent contradictions for transaction-level review.",
  sources: { candidateReport: INPUT, parsedBatchFiles: batchFiles },
  programIds: { pumpSwap: PUMPSWAP, pumpFun: PUMPFUN },
  summary: counts,
  programInstructionLabelCounts: Object.fromEntries(Object.entries(programLabelCounts).sort((a,b)=>b[1]-a[1])),
  instructionLabelCounts: Object.fromEntries(Object.entries(labelCounts).sort((a,b)=>b[1]-a[1])),
  apparentContradictionExamples: examples,
  rows
};

fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Stage 69 program-scoped swap audit:", JSON.stringify(counts, null, 2));
console.log("Wrote " + OUTPUT);
if (counts.parsedMissing !== 0 || counts.parsedFound !== candidates.length) {
  throw new Error("Stage 69 parsed transaction coverage is incomplete");
}
