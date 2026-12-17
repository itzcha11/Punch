import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY is not configured");
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const OUTPUT="trade-attribution-stage49-transient-owner-enrichment.json";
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
 const labels=tx.swapInstructionLabels||[],dir=direction(labels);
 if(dir==="mixed"||dir==="unknown")continue;
 const fam=family(labels),key=[c.classification||"unknown",fam,dir].join("|");
 if(!buckets.has(key))buckets.set(key,[]);
 buckets.get(key).push({c,tx,labels,fam,dir});
}
const selected=[],used=new Set(),keys=[...buckets.keys()].sort();
let round=0;
while(selected.length<36){
 let added=false;
 for(const key of keys){
  const rows=buckets.get(key);
  if(rows.length>round&&selected.length<36){selected.push({...rows[round],bucket:key});used.add(rows[round].c.signature);added=true;}
 }
 if(!added)break;round++;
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
 const msg=raw.transaction?.message||{},outer=msg.instructions||[];
 const pre=(raw.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT),post=(raw.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
 const ownerByAccount=new Map(),ownerSource=new Map(),mintByAccount=new Map(),initRecords=[],conflicts=[];
 function setOwner(account,owner,source,mint){
  if(!account||!owner)return;
  if(mint)mintByAccount.set(account,mint);
  const previous=ownerByAccount.get(account);
  if(previous&&previous!==owner){conflicts.push({account,previousOwner:previous,previousSource:ownerSource.get(account),newOwner:owner,newSource:source});return;}
  if(!previous||source==="pre-post-token-balance"){ownerByAccount.set(account,owner);ownerSource.set(account,source);}
 }
 for(const x of [...pre,...post]){
  const account=outer.length?null:null;
  const key=msg.accountKeys?.[x.accountIndex];
  const address=typeof key==="string"?key:key?.pubkey;
  if(address){setOwner(address,x.owner,"pre-post-token-balance",MINT);mintByAccount.set(address,MINT);}
 }
 const all=[];
 outer.forEach((ix,i)=>all.push({ix,outerIndex:i,innerIndex:null}));
 for(const g of raw.meta?.innerInstructions||[])(g.instructions||[]).forEach((ix,i)=>all.push({ix,outerIndex:g.index,innerIndex:i}));
 for(const item of all){
  const ix=item.ix,info=ix.parsed?.info||{},type=ix.parsed?.type||"";
  if(/^(initializeAccount|initializeAccount2|initializeAccount3)$/i.test(type)&&info.mint===MINT&&info.account&&info.owner){
   setOwner(info.account,info.owner,"token-account-initialize",MINT);
   initRecords.push({account:info.account,owner:info.owner,mint:info.mint,type,outerIndex:item.outerIndex,innerIndex:item.innerIndex});
  }
  if(ix.program==="spl-associated-token-account"&&/^(create|createIdempotent)$/i.test(type)&&info.mint===MINT&&info.account&&info.wallet){
   setOwner(info.account,info.wallet,"associated-token-account-create",MINT);
   initRecords.push({account:info.account,owner:info.wallet,mint:info.mint,type,outerIndex:item.outerIndex,innerIndex:item.innerIndex});
  }
 }
 const transfers=[];
 for(const item of all){
  const ix=item.ix,info=ix.parsed?.info||{},type=ix.parsed?.type||"";
  if(!["transfer","transferChecked"].includes(type))continue;
  const source=info.source||null,destination=info.destination||null;
  const inferredMint=info.mint||mintByAccount.get(source)||mintByAccount.get(destination)||null;
  if(inferredMint!==MINT)continue;
  transfers.push({
   outerIndex:item.outerIndex,outerProgramId:outer[item.outerIndex]?.programId||null,
   innerIndex:item.innerIndex,program:ix.program||null,programId:ix.programId||null,
   type,stackHeight:ix.stackHeight??null,authority:info.authority||null,
   source,sourceOwner:ownerByAccount.get(source)||null,sourceOwnerResolution:ownerSource.get(source)||null,
   destination,destinationOwner:ownerByAccount.get(destination)||null,destinationOwnerResolution:ownerSource.get(destination)||null,
   amountRaw:String(info.tokenAmount?.amount??info.amount??"")
  });
 }
 const preOwner=new Map(),postOwner=new Map();
 for(const x of pre){if(x.owner)preOwner.set(x.owner,(preOwner.get(x.owner)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));}
 for(const x of post){if(x.owner)postOwner.set(x.owner,(postOwner.get(x.owner)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));}
 const ownerDeltas=[...new Set([...preOwner.keys(),...postOwner.keys()])].map(owner=>({owner,deltaRaw:((postOwner.get(owner)||0n)-(preOwner.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
 const unknownBefore=transfers.reduce((n,x)=>n+(!x.sourceOwner?1:0)+(!x.destinationOwner?1:0),0);
 const unknownAfter=transfers.reduce((n,x)=>n+(!x.sourceOwner?1:0)+(!x.destinationOwner?1:0),0);
 samples.push({signature:pick.c.signature,bucket:pick.bucket,slot:raw.slot,
  classification:pick.c.classification,confidence:pick.c.confidence,labels:pick.labels,
  candidateWallets:pick.c.ownerCandidates||[],signerCandidates:pick.c.signerCandidates||[],
  signers:(msg.accountKeys||[]).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
  initializedPunchAccounts:initRecords,ownerResolutionConflicts:conflicts,
  ownerDeltas,tokenTransfers:transfers,unresolvedTransferEndpoints:unknownAfter,
  executionLogs:raw.meta?.logMessages||[]});
 await sleep(350);
}
const beforeUnknown=samples.reduce((n,s)=>n+(s.tokenTransfers||[]).reduce((m,t)=>m+(!t.sourceOwner?1:0)+(!t.destinationOwner?1:0),0),0);
const initCount=samples.reduce((n,s)=>n+(s.initializedPunchAccounts?.length||0),0);
const conflictCount=samples.reduce((n,s)=>n+(s.ownerResolutionConflicts?.length||0),0);
const report={version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Re-run the Stage 48 stratified sample. Resolve token-account owners first from pre/post balances, then from PUNCH-mint InitializeAccount/InitializeAccount2/InitializeAccount3 and associated-token-account creation instructions. Pre/post balance owner evidence takes precedence; conflicts are retained for review.",
 source:{candidateFile:CANDIDATES,baseFile:BASE,batchFiles},
 summary:{selected:selected.length,found:samples.filter(x=>!x.error).length,missing:samples.filter(x=>x.error).length,
  initializedPunchAccounts:initCount,ownerResolutionConflicts:conflictCount,
  unresolvedTransferEndpointsAfterEnrichment:beforeUnknown,
  routeFamilies:Object.fromEntries([...new Set(selected.map(x=>x.fam))].map(f=>[f,selected.filter(x=>x.fam===f).length])),
  labelDirections:{buy:selected.filter(x=>x.dir==="buy").length,sell:selected.filter(x=>x.dir==="sell").length}},
 samples};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 49 transient owner enrichment:",JSON.stringify(report.summary));
console.log("Wrote",OUTPUT);
