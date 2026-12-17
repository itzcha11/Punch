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
function ixRecord(ix, location, keyList, owners) {
  const programId = ix.programId || (ix.programIdIndex != null ? keyList[ix.programIdIndex] : null);
  const parsed = ix.parsed || null, info = parsed?.info || {};
  const sourceOwner = owners.get(info.source) || null, destinationOwner = owners.get(info.destination) || null;
  const tokenTransfer = ["transfer","transferChecked"].includes(parsed?.type) &&
    (info.mint === MINT || sourceOwner || destinationOwner);
  return {
    ...location, program: ix.program || null, programId,
    type: parsed?.type || null, info: parsed ? info : null,
    stackHeight: ix.stackHeight ?? null,
    punchTransfer: tokenTransfer ? {
      authority: info.authority || null, source: info.source || null, sourceOwner,
      destination: info.destination || null, destinationOwner,
      mint: info.mint || null,
      amountRaw: info.tokenAmount?.amount ?? (info.amount != null ? String(info.amount) : null),
      decimals: info.tokenAmount?.decimals ?? null
    } : null,
    rawData: parsed ? null : (ix.data || null),
    accountIndexes: (ix.accounts || []).map(a => typeof a === "number" ? a : null)
  };
}
const transactions=[];
for (const signature of SIGNATURES) {
  const tx=await rpc("getTransaction",[signature,{encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]);
  if(!tx){transactions.push({signature,error:"not-found"});continue;}
  const msg=tx.transaction?.message||{}, keys=(msg.accountKeys||[]).map(k=>typeof k==="string"?k:k.pubkey);
  const pre=(tx.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT);
  const post=(tx.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
  const owners=new Map([...pre,...post].map(x=>[keys[x.accountIndex],x.owner]));
  const amounts=list=>list.map(x=>({account:keys[x.accountIndex],owner:x.owner,raw:x.uiTokenAmount?.amount||"0"}));
  const before=new Map(pre.map(x=>[x.owner,BigInt(x.uiTokenAmount?.amount||0)]));
  const after=new Map(post.map(x=>[x.owner,BigInt(x.uiTokenAmount?.amount||0)]));
  const ownerDeltas=[...new Set([...before.keys(),...after.keys()])].map(owner=>({owner,deltaRaw:((after.get(owner)||0n)-(before.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
  const outer=(msg.instructions||[]).map((ix,index)=>ixRecord(ix,{outerIndex:index,innerIndex:null},keys,owners));
  const inner=(tx.meta?.innerInstructions||[]).flatMap(g=>g.instructions.map((ix,index)=>ixRecord(ix,{outerIndex:g.index,innerIndex:index},keys,owners)));
  const logs=(tx.meta?.logMessages||[]).map((line,index)=>({index,line}));
  const transferEdges=[...outer,...inner].filter(x=>x.punchTransfer);
  transactions.push({
    signature,slot:tx.slot,blockTime:tx.blockTime,fee:tx.meta?.fee,err:tx.meta?.err||null,
    signers:(msg.accountKeys||[]).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
    feePayer:keys[0]||null,ownerDeltas,prePunchBalances:amounts(pre),postPunchBalances:amounts(post),
    outerInstructions:outer,innerInstructions:inner,punchTransferEdges:transferEdges,executionLogs:logs
  });
  console.log(`Decomposed ${signature.slice(0,10)}`);
  await sleep(400);
}
const output={version:1,mint:MINT,createdAt:new Date().toISOString(),method:"Finalized getTransaction(jsonParsed); instruction-indexed outer/inner instruction extraction; token-account-owner mapping from pre/post token balances; execution logs retained for invocation-stack interpretation.",transactions};
fs.writeFileSync("trade-attribution-stage42-decomposition.json",JSON.stringify(output));
console.log(JSON.stringify({transactions:transactions.length,found:transactions.filter(x=>!x.error).length,missing:transactions.filter(x=>x.error).length,transferEdges:transactions.reduce((n,x)=>n+(x.punchTransferEdges?.length||0),0),output:"trade-attribution-stage42-decomposition.json"}));
