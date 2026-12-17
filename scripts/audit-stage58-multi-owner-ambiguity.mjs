import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage58-multi-owner-ambiguity-audit.json";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) throw new Error("Invalid Stage 54 input");
const cohort = report.transactions.filter(x => x.classification === "ambiguous-multiple-nonzero-oncurve-owners");
if (cohort.length !== 36) throw new Error("Expected exactly 36 multiple-nonzero-owner ambiguous transactions; got " + cohort.length);

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function rpc(method, params) {
  let lastError;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: "POST", headers: { "content-type": "application/json" },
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
  const balances = new Map();
  for (const row of rows || []) {
    if (row.mint !== MINT) continue;
    const owner = row.owner || keys[row.accountIndex] || "unknown";
    balances.set(owner, (balances.get(owner) || 0n) + BigInt(row.uiTokenAmount?.amount || "0"));
  }
  return balances;
}

const samples = [];
const totals = {
  expected: cohort.length, fetched: 0, missing: 0,
  exactFreshVsStage54OwnerDeltaMatch: 0, freshDeltaMismatch: 0,
  exactlyOneCandidateOwnerNonzero: 0, multipleCandidateOwnersNonzero: 0,
  candidateOwnerSignerAndAuthority: 0, candidateOwnerSignerOnly: 0,
  candidateOwnerAuthorityOnly: 0, candidateOwnerNeither: 0
};
for (const tx of cohort) {
  const raw = await rpc("getTransaction", [
    tx.signature,
    { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1 }
  ]);
  if (!raw) { totals.missing++; samples.push({ signature: tx.signature, error: "not-found" }); continue; }
  totals.fetched++;
  const message = raw.transaction?.message || {};
  const accountKeys = (message.accountKeys || []).map(x => typeof x === "string" ? x : x.pubkey);
  const pre = ownerBalances(raw.meta?.preTokenBalances, accountKeys);
  const post = ownerBalances(raw.meta?.postTokenBalances, accountKeys);
  const owners = new Set([...pre.keys(), ...post.keys()]);
  const freshDeltas = [...owners].map(owner => ({
    owner, deltaRaw: ((post.get(owner) || 0n) - (pre.get(owner) || 0n)).toString()
  })).filter(x => x.deltaRaw !== "0");
  const freshMap = new Map(freshDeltas.map(x => [x.owner, x.deltaRaw]));
  const expectedMap = new Map((tx.participantEvidence || []).map(x => [x.wallet, x.deltaRaw]));
  const candidateOwners = tx.ownerCandidates || [];
  const candidateDeltas = candidateOwners.map(wallet => ({
    wallet, deltaRaw: freshMap.get(wallet) || "0",
    signer: (tx.signers || []).includes(wallet),
    transferAuthority: (tx.transferAuthorities || []).includes(wallet),
    incoming: (tx.punchTransfers || []).filter(x => x.destinationOwner === wallet).reduce((n,x)=>n+BigInt(x.amountRaw||"0"),0n).toString(),
    outgoing: (tx.punchTransfers || []).filter(x => x.sourceOwner === wallet).reduce((n,x)=>n+BigInt(x.amountRaw||"0"),0n).toString()
  }));
  const freshCandidateNonzero = candidateDeltas.filter(x => BigInt(x.deltaRaw) !== 0n);
  if (freshCandidateNonzero.length === 1) totals.exactlyOneCandidateOwnerNonzero++;
  if (freshCandidateNonzero.length > 1) totals.multipleCandidateOwnersNonzero++;
  for (const c of candidateDeltas) {
    if (c.signer && c.transferAuthority) totals.candidateOwnerSignerAndAuthority++;
    else if (c.signer) totals.candidateOwnerSignerOnly++;
    else if (c.transferAuthority) totals.candidateOwnerAuthorityOnly++;
    else totals.candidateOwnerNeither++;
  }
  const matches = candidateOwners.every(wallet => (expectedMap.get(wallet) || "0") === (freshMap.get(wallet) || "0"));
  if (matches) totals.exactFreshVsStage54OwnerDeltaMatch++;
  else totals.freshDeltaMismatch++;

  const ownerSol = candidateOwners.map(wallet => {
    const i = accountKeys.indexOf(wallet);
    return { wallet, lamportDelta: i >= 0 ? String((raw.meta?.postBalances?.[i] || 0) - (raw.meta?.preBalances?.[i] || 0)) : null };
  });
  const transfers = [];
  const ownerByAccount = new Map([
    ...(raw.meta?.preTokenBalances || []), ...(raw.meta?.postTokenBalances || [])
  ].filter(x => x.mint === MINT).map(x => [accountKeys[x.accountIndex], x.owner || null]));
  const add = (ix, outerIndex, innerIndex) => {
    const info = ix.parsed?.info || {};
    if (!["transfer", "transferChecked"].includes(ix.parsed?.type || "") ||
        (info.mint !== MINT && info.tokenAmount?.mint !== MINT)) return;
    transfers.push({
      outerIndex, innerIndex, authority: info.authority || null,
      source: info.source || null, sourceOwner: ownerByAccount.get(info.source) || null,
      destination: info.destination || null, destinationOwner: ownerByAccount.get(info.destination) || null,
      amountRaw: String(info.tokenAmount?.amount ?? info.amount ?? "")
    });
  };
  (message.instructions || []).forEach((ix,i)=>add(ix,i,null));
  for (const group of raw.meta?.innerInstructions || []) (group.instructions || []).forEach((ix,i)=>add(ix,group.index,i));
  samples.push({
    signature: tx.signature, slot: raw.slot,
    priorClassification: tx.classification, priorConfidence: tx.confidence,
    signers: (message.accountKeys || []).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
    candidateOwners, candidateDeltas, ownerSol,
    freshNonzeroOwnerDeltas: freshDeltas, freshVsStoredCandidateDeltasMatch: matches,
    transfers, logMessages: (raw.meta?.logMessages || []).slice(0,80)
  });
  await sleep(250);
}
const output = {
  version: 1, mint: MINT, createdAt: new Date().toISOString(),
  scope: "complete fresh-finalized-RPC audit of all 36 Stage 54 ambiguous transactions with multiple nonzero on-curve owner deltas; compares corrected owner deltas, signers, transfer authorities, PUNCH transfer endpoints and native balance changes; no forced attribution and no production writes",
  summary: totals, samples
};
fs.writeFileSync(OUTPUT, JSON.stringify(output, null, 2));
console.log("Stage 58 multi-owner ambiguity audit:", JSON.stringify(totals, null, 2));
console.log("Wrote", OUTPUT);
if (totals.missing !== 0 || totals.fetched !== cohort.length) throw new Error("Stage 58 RPC coverage incomplete");
