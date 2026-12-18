import fs from "node:fs";
import { parseSwap } from "solana-swap-parser";

const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const dataset=JSON.parse(fs.readFileSync("trade-attribution-row-level-dataset.json","utf8"));
const stage69=JSON.parse(fs.readFileSync("trade-attribution-stage69-program-scoped-swap-audit.json","utf8"));
const ledger=JSON.parse(fs.readFileSync("input/stage90/trade-attribution-stage90-reconciled-ledger.json","utf8"));
if(dataset.mint!==MINT||dataset.rows?.length!==12832||stage69.mint!==MINT||stage69.rows?.length!==1122||ledger.mint!==MINT||ledger.summary?.confirmedUniqueTransactions!==823)throw new Error("Input validation failed");
const confirmed=new Set(ledger.trades.map(x=>x.signature));
const stage69BySig=new Map(stage69.rows.map(x=>[x.signature,x]));
const candidates=dataset.rows.filter(x=>x.attributionStatus==="high-confidence-buyer-or-seller-candidate"&&!confirmed.has(x.signature));
if(candidates.length!==8)throw new Error("Expected 8 residual high-confidence candidates, found "+candidates.length);
const rpcUrl="https://mainnet.helius-rpc.com/?api-key="+KEY;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function fetchTx(signature){let last;for(let a=0;a<8;a++){try{const r=await fetch(rpcUrl,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:signature,method:"getTransaction",params:[signature,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No result");return j.result}catch(e){last=e;if(a<7)await sleep(Math.min(1000*2**a,20000))}}throw last}
function candidate(row){const buy=row.directionCandidate==="buy";const p=buy?row.buyerParticipants?.[0]:row.sellerParticipants?.[0];if(!p?.wallet||!p?.amountRaw)throw Error("Candidate wallet or amount missing");return {wallet:p.wallet,amountRaw:String(p.amountRaw),direction:row.directionCandidate}}
const results=new Array(candidates.length);let next=0;
async function worker(){while(true){const i=next++;if(i>=candidates.length)return;const row=candidates[i],p=candidate(row),evidence=stage69BySig.get(row.signature);try{
 const tx=await fetchTx(row.signature),parsed=parseSwap(tx,{wallet:p.wallet}),side=parsed?.bought?.mint===MINT?"buy":parsed?.sold?.mint===MINT?"sell":null;
 const amount=side==="buy"?Number(parsed.bought.amount):side==="sell"?Number(parsed.sold.amount):NaN;
 const expected=Number(p.amountRaw)/1e6,relativeError=Number.isFinite(amount)&&expected>0?Math.abs(amount-expected)/expected:null;
 const amountMatch=relativeError!==null&&relativeError<=0.01;
 const directionMatch=side===p.direction;
 const success=!tx.meta?.err;
 results[i]={signature:row.signature,wallet:p.wallet,direction:p.direction,amountRaw:p.amountRaw,success,blixType:parsed?.type||"not-found",blixWallet:parsed?.wallet||null,blixPunchSide:side,blixPunchAmount:amount,expectedAmount:expected,relativeError,amountMatch,directionMatch,confirmedByBlix:success&&amountMatch&&directionMatch,stage69PumpSwapInstructions:(evidence?.pumpSwapInstructions||[]).map(x=>x.name),stage69OtherProgramSwapInstructions:(evidence?.otherProgramSwapLabels||[]).map(x=>({programId:x.programId,name:x.name})),error:null};
 }catch(e){results[i]={signature:row.signature,wallet:p.wallet,direction:p.direction,error:String(e.message||e),confirmedByBlix:false}}}}
await Promise.all(Array.from({length:4},worker));
const confirmedNow=results.filter(x=>x.confirmedByBlix);
const summary={residualCandidates:candidates.length,audited:results.length,errors:results.filter(x=>x.error).length,blixPunchSwapMatches:confirmedNow.length,byDirection:{buy:confirmedNow.filter(x=>x.direction==="buy").length,sell:confirmedNow.filter(x=>x.direction==="sell").length},productionChanges:0};
fs.writeFileSync("trade-attribution-stage91-residual-blix-audit.json",JSON.stringify({version:1,mint:MINT,scope:"Investigation only. Stage 90 ledger is not modified; no production data changed.",method:"Blix parseSwap against the eight remaining Stage 74 high-confidence candidates, using Helius getTransaction and candidate-wallet-specific parsing. A match requires successful transaction, PUNCH on the expected side, and amount agreement within 1%.",summary,transactions:results},null,2));
console.log("Stage 91 residual Blix audit",JSON.stringify(summary,null,2));
