import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY missing");
const stage80 = JSON.parse(fs.readFileSync("input/stage80.json", "utf8"));
const stage81 = JSON.parse(fs.readFileSync("input/stage81.json", "utf8"));
const bySig = new Map(stage80.results.map(x => [x.signature, x]));
const PROGRAM = "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH";
const PUNCH = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const DISCS = {
  swapWithDestination: "a8ac184dc59c8765",
  swap2WithDestination: "5f7bd5f67a0156e7"
};
const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decode58(s) {
  let n = 0n;
  for (const ch of s) {
    const d = alphabet.indexOf(ch);
    if (d < 0) throw new Error("invalid base58");
    n = n * 58n + BigInt(d);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}
const keyOf = k => typeof k === "string" ? k : k?.pubkey || null;
const rpc = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getTx(sig) {
  let last;
  for (let a = 0; a < 6; a++) {
    try {
      const r = await fetch(rpc, {
        method: "POST",
        headers: {"content-type":"application/json"},
        body: JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),
        signal: AbortSignal.timeout(30000)
      });
      if (!r.ok) throw new Error("Helius HTTP " + r.status);
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      if (!j.result) throw new Error("No transaction result");
      return j.result;
    } catch (e) {
      last = e;
      if (a < 5) await sleep(Math.min(1000 * 2 ** a, 15000));
    }
  }
  throw last || new Error("RPC failed");
}
const candidates = [];
for (const row of stage81.results) {
  const ix = (row.touchedInstructions || []).find(x => x.programId === PROGRAM);
  if (!ix) continue;
  let discriminator;
  try { discriminator = decode58(ix.data || "").subarray(0,8).toString("hex"); }
  catch { continue; }
  if (!Object.values(DISCS).includes(discriminator)) continue;
  const evidence = bySig.get(row.signature);
  if (!evidence) continue;
  candidates.push({row, ix, evidence, discriminator});
}
const results = new Array(candidates.length);
let next = 0, done = 0;
async function worker() {
  while (true) {
    const i = next++;
    if (i >= candidates.length) return;
    const {row, ix, evidence, discriminator} = candidates[i];
    try {
      const tx = await getTx(row.signature);
      const meta = tx.meta || {};
      const keys = tx.transaction?.message?.accountKeys || [];
      const account = (ix.accounts || [])[4] || null;
      const accountIndex = account ? keys.findIndex(k => keyOf(k) === account) : -1;
      const pre = (meta.preTokenBalances || []).filter(x => x.accountIndex === accountIndex);
      const post = (meta.postTokenBalances || []).filter(x => x.accountIndex === accountIndex);
      const prePunch = pre.find(x => x.mint === PUNCH);
      const postPunch = post.find(x => x.mint === PUNCH);
      const owner = postPunch?.owner || prePunch?.owner || null;
      const preRaw = BigInt(prePunch?.uiTokenAmount?.amount || "0");
      const postRaw = BigInt(postPunch?.uiTokenAmount?.amount || "0");
      const accountDelta = postRaw - preRaw;
      const wallet = row.wallet;
      const stage80Delta = BigInt(evidence.punchDeltaRaw || "0");
      const candidateAmount = BigInt(evidence.candidatePunchAmountRaw || "0");
      const success = !meta.err && !evidence.transactionError;
      const destinationOwnerMatch = owner === wallet;
      const destinationMintMatch = !!(prePunch || postPunch);
      const positiveAccountDelta = accountDelta > 0n;
      const exactAccountDelta = accountDelta === candidateAmount;
      const exactWalletDelta = stage80Delta === candidateAmount && evidence.exactPunchAmount === true;
      const ixAccounts = ix.accounts || [];
      results[i] = {
        signature: row.signature,
        wallet,
        feePayer: evidence.feePayer,
        discriminator,
        instruction: discriminator === DISCS.swapWithDestination ? "SwapWithDestination" : "Swap2WithDestination",
        destinationAccountIndex: 4,
        destinationTokenAccount: account,
        destinationAccountIndexInTransaction: accountIndex,
        destinationOwner: owner,
        destinationMint: prePunch?.mint || postPunch?.mint || null,
        destinationAuthoritySlot: ixAccounts[5] || null,
        destinationMintSlot: ixAccounts[6] || null,
        successfulTransaction: success,
        destinationOwnerMatch,
        destinationMintMatch,
        positiveDestinationAccountDelta: positiveAccountDelta,
        destinationAccountDeltaRaw: accountDelta.toString(),
        candidatePunchAmountRaw: candidateAmount.toString(),
        exactDestinationAccountAmount: exactAccountDelta,
        exactWalletPunchAmount: exactWalletDelta,
        confirmedByAllConditions: success && destinationOwnerMatch && destinationMintMatch && positiveAccountDelta && exactAccountDelta && exactWalletDelta
      };
    } catch (e) {
      results[i] = {signature:row.signature,wallet:row.wallet,discriminator,error:String(e.message||e)};
    }
    done++;
    if (done % 50 === 0 || done === candidates.length) console.log("Verified DFlow destination accounts " + done + "/" + candidates.length);
  }
}
await Promise.all(Array.from({length:4}, worker));
const good = results.filter(x => !x.error);
const summary = {
  dflowCandidates: candidates.length,
  audited: good.length,
  errors: results.length - good.length,
  swapWithDestination: good.filter(x => x.instruction === "SwapWithDestination").length,
  swap2WithDestination: good.filter(x => x.instruction === "Swap2WithDestination").length,
  destinationOwnerMatches: good.filter(x => x.destinationOwnerMatch).length,
  destinationMintMatches: good.filter(x => x.destinationMintMatch).length,
  positiveDestinationAccountDeltas: good.filter(x => x.positiveDestinationAccountDelta).length,
  exactDestinationAccountAmounts: good.filter(x => x.exactDestinationAccountAmount).length,
  exactWalletPunchAmounts: good.filter(x => x.exactWalletPunchAmount).length,
  confirmedByAllConditions: good.filter(x => x.confirmedByAllConditions).length,
  uniqueRecipientWallets: new Set(good.filter(x=>x.confirmedByAllConditions).map(x=>x.wallet)).size,
  productionChanges: 0
};
fs.writeFileSync("trade-attribution-stage86-dflow-destination-verification.json", JSON.stringify({
  version: 1,
  scope: "Investigation only. This stage verifies each DFlow destination token account directly against Helius pre/post token balances; it does not change production data.",
  method: "Match DFlow SwapWithDestination / Swap2WithDestination instruction discriminators, read destination token account at documented account index 4, re-fetch the transaction, verify the destination account's owner and PUNCH mint from pre/post token balances, and require its own positive token-account delta to equal the Stage 80 candidate amount.",
  summary,
  transactions: results
}, null, 2));
console.log("Stage 86 summary", JSON.stringify(summary, null, 2));
