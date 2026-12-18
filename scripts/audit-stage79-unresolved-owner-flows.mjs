import fs from "node:fs";

const KEY=process.env.HELIUS_API_KEY;
if(!KEY) throw new Error("HELIUS_API_KEY missing");
const INPUT="input/trade-attribution-stage75-blix-owner-validation.json";
const OUTPUT="trade-attribution-stage79-unresolved-owner-flow-audit.json";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const source=JSON.parse(fs.readFileSync(INPUT,"utf8"));
if(source.mint!==MINT||source.results?.length!==831) throw new Error("Expected all 831 Stage 75 candidates");
const candidates=source.results.filter(x=>x.status!=="owner_swap_match");
if(candidates.length!==809) throw new Error("Expected 809 unresolved candidates; got "+candidates.length);
const rpc=`https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){
 let last;
 for(let a=0;a<6;a++){
  try{
   const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});
   if(r.status===429||r.status>=500) throw Error("Helius HTTP "+r.status);
   if(!r.ok) throw Error("Helius HTTP "+r.status);
   const p=await r.json();if(p.error)throw Error(p.error.message);if(!p.result)throw Error("Transaction not found");return p.result;
  }catch(e){last=e;if(a<5)await sleep(Math.min(1000*2**a,15000));}
 }
 throw last||Error("RPC failed");
}
function keyOf(k){return typeof k==="string"?k:k?.pubkey||null;}
function tokenDeltas(meta,wallet){
 const map=new Map();
 for(const [side,list] of [["pre",meta.preTokenBalances||[]],["post",meta.postTokenBalances||[]]]){
  for(const b of list.filter(x=>x.owner===wallet)){
   const v=map.get(b.mint)||{mint:b.mint,pre:0n,post:0n,accounts:new Set()};
   v[side]+=BigInt(b.uiTokenAmount?.amount||"0");
   v.accounts.add(b.accountIndex);
   map.set(b.mint,v);
  }
 }
 return [...map.values()].map(x=>({mint:x.mint,preRaw:x.pre.toString(),postRaw:x.post.toString(),deltaRaw:(x.post-x.pre).toString(),accountIndexes:[...x.accounts]}));
}
function transferEdges(tx,wallet){
 const meta=tx.meta||{}, keys=(tx.transaction?.message?.accountKeys||[]).map(keyOf);
 const ownerByAta=new Map();
 for(const b of [...(meta.preTokenBalances||[]),...(meta.postTokenBalances||[])]) if(b.owner) ownerByAta.set(keys[b.accountIndex],b.owner);
 const out=[];
 const all=[...(tx.transaction?.message?.instructions||[]),...(meta.innerInstructions||[]).flatMap(x=>x.instructions||[])];
 for(const ix of all){
  const info=ix.parsed?.info;
  if(!info||!["transfer","transferChecked"].includes(ix.parsed?.type)) continue;
  const source=info.source||null,destination=info.destination||null;
  const sourceOwner=ownerByAta.get(source)||null,destinationOwner=ownerByAta.get(destination)||null;
  if(sourceOwner===wallet||destinationOwner===wallet){
   out.push({programId:ix.programId||null,type:ix.parsed.type,mint:info.mint||null,source,destination,sourceOwner,destinationOwner,authority:info.authority||info.multisigAuthority||null,amountRaw:info.amount||info.tokenAmount?.amount||null});
  }
 }
 return out;
}
function scopedLogs(logs){
 const stack=[],out=[];
 for(const line of logs||[]){
  const invoke=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]/);
  if(invoke){const d=Number(invoke[2]);stack.length=Math.max(0,d-1);stack[d-1]=invoke[1];continue;}
  const ix=line.match(/^Program log: Instruction:\s*([A-Za-z0-9_]+)/i);
  if(ix)out.push({programId:stack.at(-1)||null,name:ix[1]});
  const end=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);
  if(end){const i=stack.lastIndexOf(end[1]);if(i>=0)stack.length=i;}
 }
 return out;
}
let next=0,done=0;const results=new Array(candidates.length);
async function worker(){
 while(true){
  const i=next++;if(i>=candidates.length)return;
  const c=candidates[i];
  try{
   const tx=await getTx(c.signature),meta=tx.meta||{},message=tx.transaction?.message||{},keys=message.accountKeys||[];
   const walletKey=keys.find(k=>keyOf(k)===c.wallet);
   const pre=meta.preBalances||[],post=meta.postBalances||[],walletIndex=keys.findIndex(k=>keyOf(k)===c.wallet);
   const deltas=tokenDeltas(meta,c.wallet);
   const punch=deltas.find(x=>x.mint===MINT);
   const logs=scopedLogs(meta.logMessages);
   const transfers=transferEdges(tx,c.wallet);
   const inputDebits=deltas.filter(x=>x.mint!==MINT&&BigInt(x.deltaRaw)<0n);
   results[i]={signature:c.signature,wallet:c.wallet,expectedDirection:c.expectedDirection,candidatePunchAmountRaw:c.candidateAmountRaw||null,blixStatus:c.status,blixType:c.blixType||null,transactionError:meta.err||null,feePayer:keyOf(keys[0]),walletInAccountKeys:!!walletKey,walletIsSigner:typeof walletKey==="object"&&walletKey?.signer===true,walletLamportDelta:walletIndex>=0?String((post[walletIndex]||0)-(pre[walletIndex]||0)):null,punchDeltaRaw:punch?.deltaRaw||null,ownerTokenDeltas:deltas,inputTokenDebits:inputDebits,ownerTransferEdges:transfers,scopedInstructionNames:logs,programIds:[...new Set(logs.map(x=>x.programId).filter(Boolean))],error:null};
  }catch(e){results[i]={signature:c.signature,wallet:c.wallet,expectedDirection:c.expectedDirection,blixStatus:c.status,error:String(e.message||e)};}
  done++;if(done%50===0||done===candidates.length)console.log("Audited "+done+"/"+candidates.length);
 }
}
await Promise.all(Array.from({length:4},worker));
const counts={};for(const r of results)counts[r.error?"rpc_error":"audited"]=(counts[r.error?"rpc_error":"audited"]||0)+1;
const withInput=results.filter(x=>x.inputTokenDebits?.length);
const withPunchTransfer=results.filter(x=>x.ownerTransferEdges?.some(e=>e.mint===MINT||e.destinationOwner===x.wallet));
const out={version:1,mint:MINT,createdAt:new Date().toISOString(),scope:"Investigation only. No production holder, tier or reward data changed.",method:"Re-fetch all 809 Blix-unmatched Stage 74 candidates. Record every candidate-owner token mint delta, SOL lamport delta when wallet is in account keys, parsed SPL transfer edges involving candidate-owned token accounts, fee payer, signers, and log-scoped program instruction names. Do not classify as a trade automatically.",summary:{candidates:candidates.length,counts,withNonPunchTokenDebit:withInput.length,withCandidateOwnerTransferEdge:withPunchTransfer.length,productionChanges:0},results};
fs.writeFileSync(OUTPUT,JSON.stringify(out));
console.log("Stage 79 summary:",JSON.stringify(out.summary,null,2));
