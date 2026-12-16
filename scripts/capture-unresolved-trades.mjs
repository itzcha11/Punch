import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH_SECONDS = Math.floor(Date.parse("2026-12-11T09:29:00Z") / 1000);
const KEY = process.env.HELIUS_API_KEY;
const URL = `https://mainnet.helius-rpc.com/v1/parsed-events/scan?api-key=${KEY}`;
const OUTPUT = "trade-attribution-unresolved.json";
const BUDGET_MS = Number(process.env.UNRESOLVED_SCAN_BUDGET_MINUTES || 50) * 60000;
const startedAt = Date.now();
const EXCLUDE = new Set(["FnMRwJWA9N4j4GjdXhvt2DHuS6XC4aCpfubrWbmSHmVT"]);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let nextRequestAt = 0;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

async function getJson(url, options = {}, retries = 6) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt++) {
    const wait = Math.max(0, nextRequestAt - Date.now());
    nextRequestAt = Math.max(Date.now(), nextRequestAt) + 350;
    if (wait) await sleep(wait);
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) });
      if (response.ok) return await response.json();
      const body = (await response.text()).slice(0, 300);
      lastError = new Error(`HTTP ${response.status}: ${body}`);
      if (response.status !== 429 && response.status < 500) throw lastError;
    } catch (error) { lastError = error; }
    if (attempt < retries - 1) await sleep(Math.min(2000 * (2 ** attempt), 30000));
  }
  throw lastError || new Error("Helius request failed");
}

function getOwnerBalances(entries) {
  const balances = {};
  for (const entry of entries || []) {
    if (entry.mint !== MINT || !entry.owner) continue;
    const amount = Number(entry.uiTokenAmount?.amount || 0);
    if (!Number.isSafeInteger(amount)) throw new Error("Unsafe PUNCH raw token amount");
    balances[entry.owner] = (balances[entry.owner] || 0) + amount;
  }
  return balances;
}
function getMessage(tx) { return tx.rawTransaction?.transaction?.message || tx.rawTransaction?.message || {}; }
function getSigners(tx) {
  const message = getMessage(tx);
  const keys = message.accountKeys || [];
  const required = Number(message.header?.numRequiredSignatures);
  if (!Number.isInteger(required) || required < 1 || required > keys.length) return null;
  return keys.slice(0, required).map(key => typeof key === "string" ? key : key?.pubkey || null).filter(Boolean);
}
function getLogs(tx) { return tx.rawTransaction?.meta?.logMessages || tx.logMessages || []; }
function isSwap(tx) {
  return getLogs(tx).some(line => /Program log: Instruction:\\s*(?:[A-Za-z0-9_]*Swap[A-Za-z0-9_]*|Buy[A-Za-z0-9_]*|Sell[A-Za-z0-9_]*)\\b/i.test(line));
}

const output = {
  version: 1, mint: MINT, launch: "2026-12-11T09:29:00Z", createdAt: new Date().toISOString(),
  scan: { paginationToken: null, done: false, pages: 0, transactions: 0, swaps: 0, unresolved: 0 },
  unresolved: []
};
const seen = new Set();
while (!output.scan.done && Date.now() - startedAt < BUDGET_MS - 60000) {
  const body = { address: MINT, match: { mints: [{ mint: MINT }] }, tokenAccounts: "balanceChanged",
    sortOrder: "asc", status: "succeeded", commitment: "finalized", returnShape: "transactions",
    rawTransaction: "json", time: { gte: LAUNCH_SECONDS }, limit: 100, budget: { maxScannedTransactions: 10000 } };
  if (output.scan.paginationToken) body.paginationToken = output.scan.paginationToken;
  const response = await getJson(URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (response.error) throw new Error(JSON.stringify(response.error));
  if (!Array.isArray(response.data)) throw new Error("Unexpected Helius scan response");
  let applied = 0;
  for (const tx of response.data) {
    if (!tx.signature || seen.has(tx.signature) || tx.rawTransaction?.meta?.err) continue;
    seen.add(tx.signature); applied++; output.scan.transactions++;
    if (!isSwap(tx)) continue;
    output.scan.swaps++;
    const meta = tx.rawTransaction?.meta;
    if (!meta) { output.unresolved.push({ signature: tx.signature, reason: "missing-transaction-metadata" }); continue; }
    const before = getOwnerBalances(meta.preTokenBalances);
    const after = getOwnerBalances(meta.postTokenBalances);
    const changedOwners = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .map(wallet => ({ wallet, deltaRaw: (after[wallet] || 0) - (before[wallet] || 0) }))
      .filter(item => item.deltaRaw !== 0 && !EXCLUDE.has(item.wallet));
    const signers = getSigners(tx);
    if (!signers) {
      output.unresolved.push({ signature: tx.signature, reason: "signer-metadata-unavailable", changedOwners, signers: null, instructions: getLogs(tx).filter(x => /Instruction:/i.test(x)).slice(0, 20) });
      continue;
    }
    const signerOwners = changedOwners.filter(item => signers.includes(item.wallet));
    if (signerOwners.length !== 1) {
      output.unresolved.push({ signature: tx.signature, reason: signerOwners.length ? "multiple-signer-owners-changed" : "no-signer-owner-balance-change", changedOwners, signers, instructions: getLogs(tx).filter(x => /Instruction:/i.test(x)).slice(0, 20) });
    }
  }
  output.scan.pages++;
  const next = response.paginationToken || null;
  const stoppedOn = response.scan?.stoppedOn;
  console.log("Unresolved capture page", output.scan.pages, "| returned", response.data.length, "| applied", applied, "| swaps", output.scan.swaps, "| unresolved", output.unresolved.length, "| stoppedOn", stoppedOn);
  if (next) {
    if (next === output.scan.paginationToken) throw new Error("Helius repeated pagination token");
    output.scan.paginationToken = next;
  } else {
    if (stoppedOn !== "windowEnd") throw new Error(`Scan ended unexpectedly: stoppedOn=${stoppedOn}`);
    output.scan.paginationToken = null; output.scan.done = true; output.scan.completedAt = new Date().toISOString();
  }
  output.updatedAt = new Date().toISOString();
  fs.writeFileSync(OUTPUT, JSON.stringify(output));
}
output.updatedAt = new Date().toISOString();
fs.writeFileSync(OUTPUT, JSON.stringify(output));
console.log("Unresolved capture summary:", JSON.stringify({ done: output.scan.done, pages: output.scan.pages, transactions: output.scan.transactions, swaps: output.scan.swaps, unresolved: output.unresolved.length }));
if (!output.scan.done) throw new Error("Unresolved capture budget exhausted; rerun to continue from the saved pagination token");