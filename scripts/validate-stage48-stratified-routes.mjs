import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY is not configured");
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const OUTPUT="trade-attribution-stage48-stratified-route-validation.json";
const candidates=JSON.parse(fs.readFileSync(CANDIDATES,"utf8"));
const base=JSON.parse(fs.readFileSync(BASE,"utf8"));
if(candidates.mint!==MINT||base.mint!==MINT)throw new Error("Mint mismatch");
const parsed=new Map();
function load(file,batch=false){
 const d=JSON.parse(fs.readFileSync(file,"utf8"));
 if(d.version!==1||d.mint!==MINT||!Array.isArray(d.transactions))throw new Error("Invalid "+file);
 for(const tx of d.transactions)if(tx.signature&&(!parsed.has(tx.signature)||batch))parsed.set(tx.signature,tx);
}
load(BASE);
const batchFiles=fs.readdirSync(".").filter(x=>x.startsWith("trade-attribution-parsed-batch-")&&x.endsWith(".json")).sort();
for(const f of batchFiles)load(f,true);
function family(labels){
 if(labels.some(x=>/ExecuteLimitOrder|PlaceTakeOrder|FulfillOrderViaRouteSwap|CloseOrder/i.test(x)))return "limit-order";
 if(labels.some(x=>/SwapByDexRouter|SwapTobV3|SwapTobWithReceiver|SwapTobEnhanced/i.test(x)))return "dex-router";
 if(labels.some(x=>/MultiHopJupiter|SharedAccountsRoute|RouteV2|RouteWithTokenLedger/i.test(x)))return "jupiter-route";
 if(labels.some(x=>/BuyV3|SellV3|Swap2WithDestination|CreateCoinAndBuy/i.test(x)))return "pumpfun-style";
 if(labels.some(x=>/BuyExactQuoteIn|BuyExactSolIn|SellV2|SellExactIn/i.test(x)))return "quote-swap-route";
 if(labels.some(x=>/FlashPreSwap|FlashPostSwap|FlashSwapStart|FlashSwapFinish/i.test(x)))return "flash-route";
 return "other";
}
function direction(labels){
 const b=labels.some(x=>/^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x));
 const s=labels.some(x=>/^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x));
 return b&&s?"mixed":b?"buy":s?"sell":"unknown";
}
const buckets=new Map();
for(const c of candidates.transactions||[]){
 const tx=parsed.get(c.signature);if(!tx)continue;
 const labels=tx.swapInstructionLabels||[];
 const dir=direction(labels);if(dir==="mixed"||dir==="unknown")continue;
 const fam=family(labels);
 const key=[c.classification||"unknown",fam,dir].join("|");
 if(!buckets.has(key))buckets.set(key,[]);
 buckets.get(key).push({c,tx,labels,fam,dir});
}
for(const rows of buckets.values())rows.sort((a,b)=>a.signature?.localeCompare(b.signature)||0);
const selected=[];
const keys=[...buckets.keys()].sort();
let round=0;
while(selected.length<36){
 let added=false;
 for(const key of keys){
  const rows=buckets.get(key);
  if(rows.length>round&&selected.length<36){selected.push({...rows[round],bucket:key});added=true;}
 }
 if(!added)break;
 round++;
}
const RPC=`https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function rpc(method,params){
 let error;
 for(let n=0;n<6;n++){
  try{
   const r=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(45000)});
   if(!r.ok)throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0,200)}`);
   const j=await r.json();if(j.error)throw new Error(JSON.stringify(j.error));return j.result;
  }catch(e){error=e;if(n<5)await sleep(Math.min(1000*2**n,15000));}
 }
 throw error;
}
const samples=[];
for(const pick of selected){
 const raw=await rpc("getTransaction",[pick.c.signature,{encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]);
 if(!raw){samples.push({signature:pick.c.signature,bucket:pick.bucket,error:"not-found"});continue;}
 const msg=raw.transaction?.message||{},keys=(msg.accountKeys||[]).map(x=>typeof x==="string"?x:x.pubkey);
 const pre=(raw.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT),post=(raw.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
 const owners=new Map([...pre,...post].map(x=>[keys[x.accountIndex],x.owner||null]));
 const before=new Map(),after=new Map();
 for(const x of pre)if(x.owner)before.set(x.owner,(before.get(x.owner)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));
 for(const x of post)if(x.owner)after.set(x.owner,(after.get(x.owner)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));
 const ownerDeltas=[...new Set([...before.keys(),...after.keys()])].map(owner=>({owner,deltaRaw:((after.get(owner)||0n)-(before.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
 const transfers=[];
 const add=(ix,outerIndex,innerIndex)=>{
  const info=ix.parsed?.info||{};
  if(!["transfer","transferChecked"].includes(ix.parsed?.type||"")||info.mint!==MINT)return;
  transfers.push({outerIndex,outerProgramId:msg.instructions?.[outerIndex]?.programId||null,
   innerIndex,program:ix.program||null,programId:ix.programId||null,type:ix.parsed.type,
   stackHeight:ix.stackHeight??null,authority:info.authority||null,
   source:info.source||null,sourceOwner:owners.get(info.source)||null,
   destination:info.destination||null,destinationOwner:owners.get(info.destination)||null,
   amountRaw:String(info.tokenAmount?.amount??info.amount??"")});
 };
 (msg.instructions||[]).forEach((ix,i)=>add(ix,i,null));
 for(const g of raw.meta?.innerInstructions||[])(g.instructions||[]).forEach((ix,i)=>add(ix,g.index,i));
 samples.push({signature:pick.c.signature,bucket:pick.bucket,slot:raw.slot,
  classification:pick.c.classification,confidence:pick.c.confidence,direction:pick.c.direction,
  labels:pick.labels,routeFamily:pick.fam,labelDirection:pick.dir,
  suggestedWallet:pick.c.suggestedWallet||null,ownerCandidates:pick.c.ownerCandidates||[],
  signerCandidates:pick.c.signerCandidates||[],participantEvidence:pick.c.participantEvidence||[],
  signers:(msg.accountKeys||[]).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
  ownerDeltas,tokenTransfers:transfers,executionLogs:raw.meta?.logMessages||[]});
 await sleep(350);
}
const routeCounts={},directionCounts={},classCounts={};
for(const s of selected){routeCounts[s.fam]=(routeCounts[s.fam]||0)+1;directionCounts[s.dir]=(directionCounts[s.dir]||0)+1;classCounts[s.c.classification]=(classCounts[s.c.classification]||0)+1;}
const report={version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Deterministic stratified sample across existing candidate classifications, instruction families and buy/sell labels; freshly retrieve finalized transactions and inspect PUNCH transfer owners, authorities and invocation logs. The sample is diagnostic and does not itself establish precision.",
 source:{candidateFile:CANDIDATES,baseFile:BASE,batchFiles,parsedSignatures:parsed.size,candidateSignatures:(candidates.transactions||[]).length},
 summary:{availableBuckets:buckets.size,selected:selected.length,found:samples.filter(x=>!x.error).length,missing:samples.filter(x=>x.error).length,selectedByRouteFamily:routeCounts,selectedByDirection:directionCounts,selectedByClassification:classCounts},
 samples};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 48 stratified route validation:",JSON.stringify(report.summary));
console.log("Wrote",OUTPUT);
