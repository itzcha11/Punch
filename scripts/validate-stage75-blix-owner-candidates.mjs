import fs from "node:fs";
import { parseSwap } from "solana-swap-parser";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-row-level-dataset.json";
const STAGE69 = "trade-attribution-stage69-program-scoped-swap-audit.json";
const OUTPUT = "trade-attribution-stage75-blix-owner-validation.json";
const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY secret missing");

const data = JSON.parse(fs.readFileSync(INPUT, "utf8"));
const stage69 = JSON.parse(fs.readFileSync(STAGE69, "utf8"));
if (data.version !== 2 || data.mint !== MINT || data.rows?.length !== 12832) throw new Error("Incomplete row-level dataset");
if (stage69.mint !== MINT || stage69.rows?.length !== 1122) throw new Error("Incomplete Stage 69 audit");
const stage69BySig = new Map(stage69.rows.map(x => [x.signature, x]));
const candidates = data.rows.filter(x => x.attributionStatus === "high-confidence-buyer-or-seller-candidate");
if (candidates.length !== 831) throw new Error("Expected exactly 831 Stage 74 candidates; found " + candidates.length);

const rpcUrl = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let next = 0, completed = 0;
const results = new Array(candidates.length);
async function fetchTx(signature) {
  let last;
  for (let attempt=0; attempt<6; attempt++) {
    try {
      const response = await fetch(rpcUrl, {
        method:"POST", headers:{"content-type":"application/json"},
        body:JSON.stringify({jsonrpc:"2.0",id:signature,method:"getTransaction",params:[signature,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),
        signal:AbortSignal.timeout(30000)
      });
      if (response.status===429 || response.status>=500) throw new Error("Helius HTTP "+response.status);
      if (!response.ok) throw new Error("Helius HTTP "+response.status);
      const payload=await response.json();
      if (payload.error) throw new Error(payload.error.message || JSON.stringify(payload.error));
      if (!payload.result) throw new Error("Transaction not found");
      return payload.result;
    } catch(e) { last=e; if(attempt<5) await sleep(Math.min(1000*2**attempt,15000)); }
  }
  throw last || new Error("RPC failed");
}
function classify(row, parsed) {
  const expected = row.directionCandidate;
  const p = expected==="buy" ? row.buyerParticipants?.[0] : row.sellerParticipants?.[0];
  if (!p?.wallet || !p?.amountRaw) return {status:"invalid_candidate_shape"};
  const side = parsed?.bought?.mint===MINT ? "buy" : parsed?.sold?.mint===MINT ? "sell" : null;
  const amount = side==="buy" ? Number(parsed.bought.amount) : side==="sell" ? Number(parsed.sold.amount) : NaN;
  const expectedAmount = Number(p.amountRaw)/1e6;
  const relativeError = Number.isFinite(amount) && expectedAmount>0 ? Math.abs(amount-expectedAmount)/expectedAmount : null;
  const typeIsSwap = ["buy","sell","swap"].includes(parsed?.type);
  if (!side || !typeIsSwap) return {status: parsed?.type==="transfer" ? "owner_movement_not_swap" : "no_owner_swap_detected", blixType:parsed?.type||null, blixWallet:parsed?.wallet||null};
  if (side!==expected) return {status:"direction_mismatch", blixType:parsed.type, blixWallet:parsed.wallet, blixPunchSide:side, blixPunchAmount:amount, expectedAmount, relativeError};
  if (!Number.isFinite(relativeError) || relativeError>0.01) return {status:"amount_mismatch", blixType:parsed.type, blixWallet:parsed.wallet, blixPunchSide:side, blixPunchAmount:amount, expectedAmount, relativeError};
  return {status:"owner_swap_match", blixType:parsed.type, blixWallet:parsed.wallet, blixPunchSide:side, blixPunchAmount:amount, expectedAmount, relativeError};
}
async function worker() {
  while (true) {
    const index=next++;
    if(index>=candidates.length) return;
    const row=candidates[index];
    const expected=row.directionCandidate;
    const participant=expected==="buy" ? row.buyerParticipants?.[0] : row.sellerParticipants?.[0];
    const wallet=participant?.wallet;
    const evidence=stage69BySig.get(row.signature);
    try {
      if(!wallet) throw new Error("Candidate wallet missing");
      if(!evidence) throw new Error("Stage 69 instruction evidence missing");
      const tx=await fetchTx(row.signature);
      const parsed=parseSwap(tx,{wallet});
      const check=classify(row,parsed);
      results[index]={
        signature:row.signature, wallet, expectedDirection:expected,
        candidateAmountRaw:String(participant.amountRaw),
        stage69PumpSwapInstructions:(evidence.pumpSwapInstructions||[]).map(x=>x.name),
        stage69OtherSwapInstructions:(evidence.otherProgramSwapLabels||[]).map(x=>x.name),
        ...check, error:null
      };
    } catch(e) {
      results[index]={signature:row.signature,wallet:wallet||null,expectedDirection:expected,status:"rpc_or_parse_error",error:String(e.message||e)};
    }
    completed++;
    if(completed%50===0 || completed===candidates.length) console.log("Validated "+completed+"/"+candidates.length);
  }
}
await Promise.all(Array.from({length:4},()=>worker()));
const counts={};
for(const r of results) counts[r.status]=(counts[r.status]||0)+1;
const matched=results.filter(x=>x.status==="owner_swap_match");
const walletStats=new Map();
for(const r of matched){const w=walletStats.get(r.wallet)||{wallet:r.wallet,matchedBuys:0,matchedSells:0,signatures:[]};if(r.expectedDirection==="buy")w.matchedBuys++;else w.matchedSells++;w.signatures.push(r.signature);walletStats.set(r.wallet,w);}
const output={
 version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"All 831 Stage 74 candidate transactions fetched from Helius RPC and independently parsed with Blix parseSwap(transaction,{wallet:candidateWallet}). A match requires the selected candidate owner to have PUNCH on the expected side of a genuine swap and the Blix PUNCH amount to agree with the candidate owner delta within 1%. DEX instruction presence alone is not treated as proof.",
 scope:"Investigation only. No production holder or rewards data changed.",
 input:{transactions:data.rows.length,candidates:candidates.length,stage69Rows:stage69.rows.length},
 summary:{checked:results.length,counts,ownerSwapMatches:matched.length,matchedWallets:walletStats.size,confirmedTransactions:0,productionChanges:0},
 matchedWallets:[...walletStats.values()].sort((a,b)=>(b.matchedBuys+b.matchedSells)-(a.matchedBuys+a.matchedSells)),
 results
};
fs.writeFileSync(OUTPUT,JSON.stringify(output));
console.log("Stage 75 Blix owner validation:",JSON.stringify(output.summary,null,2));
console.log("Wrote "+OUTPUT);
