import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY) throw new Error("HELIUS_API_KEY missing");
const INPUT="input/trade-attribution-stage79-unresolved-owner-flow-audit.json";
const OUTPUT="trade-attribution-stage80-signer-funding-audit.json";
const source=JSON.parse(fs.readFileSync(INPUT,"utf8"));
const candidates=source.results.filter(x=>!x.error);
if(candidates.length!==806) throw new Error("Expected 806 Stage 79 audited rows; got "+candidates.length);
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
function scopedLogs(logs){
 const stack=[],out=[];
 for(const line of logs||[]){
  const invoke=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \\[(\\d+)\\]/);
  if(invoke){const d=Number(invoke[2]);stack.length=Math.max(0,d-1);stack[d-1]=invoke[1];continue;}
  const ix=line.match(/^Program log: Instruction:\\s*([A-Za-z0-9_]+)/i);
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
   const tx=await getTx(c.signature),meta=tx.meta||{},keys=tx.transaction?.message?.accountKeys||[];
   const signers=keys.filter(k=>typeof k==="object"&&k.signer===true).map(keyOf);
   const pre=meta.preBalances||[],post=meta.postBalances||[];
   const solChanges=keys.map((k,j)=>({account:keyOf(k),deltaLamports:String((post[j]||0)-(pre[j]||0))})).filter(x=>x.deltaLamports!=="0");
   const logs=scopedLogs(meta.logMessages);
   const edges=c.ownerTransferEdges||[];
   const edge=edges.find(e=>e.mint==="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump"&&e.destinationOwner===c.wallet)||null;
   results[i]={signature:c.signature,wallet:c.wallet,feePayer:c.feePayer,signers,recipientIsSigner:signers.includes(c.wallet),walletInAccountKeys:c.walletInAccountKeys,punchDeltaRaw:c.punchDeltaRaw,candidatePunchAmountRaw:c.candidatePunchAmountRaw,exactPunchAmount:c.punchDeltaRaw===c.candidatePunchAmountRaw,transferSourceOwner:edge?.sourceOwner||null,transferAuthority:edge?.authority||null,transferAmountRaw:edge?.amountRaw||null,solChanges,scopedInstructionNames:logs,transactionError:meta.err||null,error:null};
  }catch(e){results[i]={signature:c.signature,wallet:c.wallet,error:String(e.message||e)};}
  done++;if(done%50===0||done===candidates.length)console.log("Audited "+done+"/"+candidates.length);
 }
}
await Promise.all(Array.from({length:4},worker));
const good=results.filter(x=>!x.error);
const signerCounts={};for(const r of good)for(const s of r.signers)signerCounts[s]=(signerCounts[s]||0)+1;
const summary={
 candidates:candidates.length,audited:good.length,errors:results.length-good.length,
 recipientSigner:good.filter(x=>x.recipientIsSigner).length,
 uniqueRecipients:new Set(good.map(x=>x.wallet)).size,
 uniqueFeePayers:new Set(good.map(x=>x.feePayer)).size,
 uniqueSigners:new Set(good.flatMap(x=>x.signers)).size,
 exactPunchAmount:good.filter(x=>x.exactPunchAmount).length,
 uniqueTransferAuthorities:new Set(good.map(x=>x.transferAuthority).filter(Boolean)).size,
 uniqueSourceOwners:new Set(good.map(x=>x.transferSourceOwner).filter(Boolean)).size,
 topSigners:Object.entries(signerCounts).sort((a,b)=>b[1]-a[1]).slice(0,20).map(([address,count])=>({address,count})),
 productionChanges:0
};
const out={version:1,mint:source.mint,createdAt:new Date().toISOString(),scope:"Investigation only. No production holder, tier or reward data changed.",method:"Re-fetch the 806 successfully audited Stage 79 candidates and record every transaction signer, SOL balance delta, PUNCH transfer source owner and authority, exact candidate amount match, and log-scoped instruction names. Signers and fee payers are leads, not assumed buyers.",summary,results};
fs.writeFileSync(OUTPUT,JSON.stringify(out));
console.log("Stage 80 summary:",JSON.stringify(summary,null,2));
