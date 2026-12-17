import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const SIGNATURES = [
  "3BmLbFTXdcfUZKakfS8zDr3wTcyhDVXyxXPcE6Q1xF3YhzkKcASy9naYjPcj3eM65G6fRzQdWHKher8FqqP3DNFi",
  "5UXXbvgf1GubbAbSZdJwL7Q6xgAGcYebXSxmm1GHir7eoARKeuZ1xnRZz2Q9Xs5Xok2etGMyneyBB22VpNNW6BrN",
  "W2n61J7KvfiEtG2zt81MWGCLzaRYzK1h5vmLW6NLpi7wzYsJzyngYDykDmJccKj34TMSGxQoiCQ15eAR1Rof4N8",
  "51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL"
];
const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function rpc(method, params) {
  let error;
  for (let n=0;n<6;n++) {
    try {
      const r=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(45000)});
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0,200)}`);
      const j=await r.json(); if(j.error) throw new Error(JSON.stringify(j.error)); return j.result;
    } catch(e) { error=e; if(n<5) await sleep(Math.min(1000*2**n,15000)); }
  }
  throw error;
}
function balancesByAccount(rows, keys) {
  return rows.map(x=>({
    account:keys[x.accountIndex] || null, owner:x.owner || null,
    raw:BigInt(x.uiTokenAmount?.amount || "0").toString(),
    decimals:x.uiTokenAmount?.decimals ?? null
  }));
}
function aggregateByOwner(rows) {
  const totals=new Map();
  for (const row of rows) {
    if (!row.owner) continue;
    totals.set(row.owner,(totals.get(row.owner)||0n)+BigInt(row.uiTokenAmount?.amount||"0"));
  }
  return totals;
}
function deltaMap(pre,post) {
  const before=aggregateByOwner(pre), after=aggregateByOwner(post);
  return [...new Set([...before.keys(),...after.keys()])].map(owner=>({
    owner,preRaw:(before.get(owner)||0n).toString(),
    postRaw:(after.get(owner)||0n).toString(),
    deltaRaw:((after.get(owner)||0n)-(before.get(owner)||0n)).toString()
  })).filter(x=>x.deltaRaw!=="0");
}
const transactions=[];
for (const signature of SIGNATURES) {
  const tx=await rpc("getTransaction",[signature,{encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]);
  if(!tx){transactions.push({signature,error:"not-found"});continue;}
  const msg=tx.transaction?.message||{};
  const keys=(msg.accountKeys||[]).map(k=>typeof k==="string"?k:k.pubkey);
  const pre=(tx.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT);
  const post=(tx.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
  const owners=new Map([...pre,...post].map(x=>[keys[x.accountIndex],x.owner||null]));
  const transferInstructions=[];
  const collect=(ix,outerIndex,innerIndex)=>{
    const parsed=ix.parsed||null, info=parsed?.info||{};
    if(!["transfer","transferChecked"].includes(parsed?.type||"")) return;
    const source=info.source||null,destination=info.destination||null;
    const sourceOwner=owners.get(source)||null,destinationOwner=owners.get(destination)||null;
    if(info.mint!==MINT && !sourceOwner && !destinationOwner) return;
    transferInstructions.push({
      outerIndex,innerIndex,program:ix.program||null,programId:ix.programId||null,
      type:parsed.type,stackHeight:ix.stackHeight??null,
      authority:info.authority||null,source,sourceOwner,destination,destinationOwner,
      mint:info.mint||null,
      amountRaw:String(info.tokenAmount?.amount??info.amount??"")
    });
  };
  (msg.instructions||[]).forEach((ix,i)=>collect(ix,i,null));
  for(const group of tx.meta?.innerInstructions||[])
    (group.instructions||[]).forEach((ix,i)=>collect(ix,group.index,i));
  const preAccounts=balancesByAccount(pre,keys),postAccounts=balancesByAccount(post,keys);
  const preOwnerCounts=new Map(),postOwnerCounts=new Map();
  for(const x of preAccounts) if(x.owner) preOwnerCounts.set(x.owner,(preOwnerCounts.get(x.owner)||0)+1);
  for(const x of postAccounts) if(x.owner) postOwnerCounts.set(x.owner,(postOwnerCounts.get(x.owner)||0)+1);
  transactions.push({
    signature,slot:tx.slot,err:tx.meta?.err||null,
    feePayer:keys[0]||null,
    signers:(msg.accountKeys||[]).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
    prePunchBalances:preAccounts,postPunchBalances:postAccounts,
    duplicateOwnerAccounts:{
      pre:[...preOwnerCounts].filter(([,n])=>n>1).map(([owner,count])=>({owner,count})),
      post:[...postOwnerCounts].filter(([,n])=>n>1).map(([owner,count])=>({owner,count}))
    },
    correctedOwnerDeltas:deltaMap(pre,post),
    transferInstructions,
    executionLogs:tx.meta?.logMessages||[]
  });
  console.log(`Reconciled ${signature.slice(0,10)}`);
  await sleep(400);
}
const report={
  version:1,mint:MINT,createdAt:new Date().toISOString(),
  method:"Fresh finalized Helius getTransaction(jsonParsed). Owner balances are summed across every PUNCH token account per owner before calculating deltas; per-account balances and transfer instruction endpoints are retained for audit.",
  transactions
};
fs.writeFileSync("trade-attribution-stage43-owner-reconciliation.json",JSON.stringify(report));
console.log(JSON.stringify({
  transactions:transactions.length,found:transactions.filter(x=>!x.error).length,
  duplicateOwnerCases:transactions.filter(x=>(x.duplicateOwnerAccounts?.pre.length||0)+(x.duplicateOwnerAccounts?.post.length||0)>0).length,
  transferInstructions:transactions.reduce((n,x)=>n+(x.transferInstructions?.length||0),0),
  output:"trade-attribution-stage43-owner-reconciliation.json"
}));
