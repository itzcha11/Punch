import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY) throw new Error("HELIUS_API_KEY is not configured");
const INPUT="trade-attribution-stage61-multi-signer-network-profile.json";
const OUTPUT="trade-attribution-stage62-multi-signer-rpc-sample.json";
const profile=JSON.parse(fs.readFileSync(INPUT,"utf8"));
if(profile.mint!==MINT||profile.summary?.parsedTarget!==2250) throw new Error("Invalid Stage 61 profile");
const candidates=profile.transactions;
const pairBuckets=new Map();
for(const row of candidates){
 const key=[...row.signers].sort().join("|");
 if(!pairBuckets.has(key))pairBuckets.set(key,[]);
 pairBuckets.get(key).push(row);
}
const ranked=[...pairBuckets.entries()].map(([pair,rows])=>({pair,rows})).sort((a,b)=>b.rows.length-a.rows.length);
const selected=[],seen=new Set();
for(const group of ranked){
 if(selected.length>=40)break;
 const row=group.rows[Math.floor(group.rows.length/2)];
 if(!seen.has(row.signature)){selected.push({...row,pairFrequency:group.rows.length});seen.add(row.signature);}
}
const RPC=`https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function rpc(method,params){
 let last;
 for(let i=0;i<6;i++)try{
  const res=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(45000)});
  if(!res.ok)throw new Error("HTTP "+res.status);
  const j=await res.json();if(j.error)throw new Error(JSON.stringify(j.error));return j.result;
 }catch(e){last=e;if(i<5)await sleep(Math.min(1000*2**i,15000));}
 throw last;
}
const samples=[];
for(const pick of selected){
 const raw=await rpc("getTransaction",[pick.signature,{encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]);
 if(!raw){samples.push({signature:pick.signature,error:"not-found"});continue;}
 const message=raw.transaction?.message||{};
 const keyRows=message.accountKeys||[];
 const keys=keyRows.map(x=>typeof x==="string"?x:x.pubkey);
 const signerRows=keyRows.filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey);
 const feePayer=keys[0]||null;
 const preRows=(raw.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT);
 const postRows=(raw.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
 const ownerMap=new Map([...preRows,...postRows].map(x=>[keys[x.accountIndex],x.owner||null]));
 const balances=rows=>{const m=new Map();for(const x of rows){const o=x.owner||keys[x.accountIndex]||"unknown";m.set(o,(m.get(o)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));}return m;};
 const pre=balances(preRows),post=balances(postRows),owners=new Set([...pre.keys(),...post.keys()]);
 const deltas=[...owners].map(owner=>({owner,deltaRaw:((post.get(owner)||0n)-(pre.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
 const transfers=[];
 const add=(ix,outer,inner)=>{
  const info=ix.parsed?.info||{};
  if(!["transfer","transferChecked"].includes(ix.parsed?.type||"")||(info.mint!==MINT&&info.tokenAmount?.mint!==MINT))return;
  transfers.push({outer,inner,authority:info.authority||null,sourceOwner:ownerMap.get(info.source)||null,destinationOwner:ownerMap.get(info.destination)||null,amountRaw:String(info.tokenAmount?.amount??info.amount??"")});
 };
 (message.instructions||[]).forEach((ix,i)=>add(ix,i,null));
 for(const g of raw.meta?.innerInstructions||[])(g.instructions||[]).forEach((ix,i)=>add(ix,g.index,i));
 samples.push({
  signature:pick.signature,slot:raw.slot,pairFrequency:pick.pairFrequency,signers:signerRows,feePayer,
  feePayerIsSigner:signerRows.includes(feePayer),
  candidateSigners:pick.signers,
  signerPositions:pick.signers.map(w=>({wallet:w,accountKeyIndex:keys.indexOf(w),isFeePayer:w===feePayer,isSigner:signerRows.includes(w)})),
  signerOwnsPunchBeforeOrAfter:[...new Set([...preRows,...postRows].map(x=>x.owner).filter(Boolean))].filter(w=>pick.signers.includes(w)),
  ownerDeltas:deltas,transferAuthorities:[...new Set(transfers.map(x=>x.authority).filter(Boolean))],
  punchTransfers:transfers,labels:pick.labels,directionLabel:pick.directionLabel,
  logPrograms:(raw.meta?.logMessages||[]).filter(x=>x.startsWith("Program ")).slice(0,40)
 });
 await sleep(250);
}
const found=samples.filter(x=>!x.error);
const feeCounts={};
for(const x of found)feeCounts[x.feePayer]=(feeCounts[x.feePayer]||0)+1;
const signerCounts={};
for(const x of found)for(const w of x.signers)signerCounts[w]=(signerCounts[w]||0)+1;
const summary={
 selected:selected.length,finalizedFetched:found.length,missing:samples.length-found.length,
 feePayerIsSigner:found.filter(x=>x.feePayerIsSigner).length,
 feePayerAlsoPunchOwner:found.filter(x=>x.signerOwnsPunchBeforeOrAfter.includes(x.feePayer)).length,
 candidateSignerIsFeePayer:found.filter(x=>x.candidateSigners.includes(x.feePayer)).length,
 anyCandidateSignerOwnsPunch:found.filter(x=>x.signerOwnsPunchBeforeOrAfter.length>0).length,
 anyCandidateSignerIsTransferAuthority:found.filter(x=>x.punchTransfers.some(t=>x.candidateSigners.includes(t.authority))).length,
 topFeePayers:Object.entries(feeCounts).sort((a,b)=>b[1]-a[1]).slice(0,20),
 signerOccurrences:Object.entries(signerCounts).sort((a,b)=>b[1]-a[1]).slice(0,20)
};
const output={version:1,mint:MINT,createdAt:new Date().toISOString(),scope:"Stratified finalized-RPC sample from the most recurrent signer-pair groups in the 2,250 multiple-signer/no-owner cohort. Inspects fee payer position, signer roles, PUNCH owner balance deltas, PUNCH transfer authorities and runtime program logs. Association is not ownership proof; no production writes.",source:{stage61:INPUT,coSignerPairs:ranked.length},summary,samples};
fs.writeFileSync(OUTPUT,JSON.stringify(output,null,2));
console.log(JSON.stringify(summary,null,2));
if(found.length!==selected.length)throw new Error("Incomplete finalized RPC sample");
