import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY is not configured");
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const OUTPUT="trade-attribution-stage47-instruction-path-samples.json";
const candidateReport=JSON.parse(fs.readFileSync(CANDIDATES,"utf8"));
const base=JSON.parse(fs.readFileSync(BASE,"utf8"));
if(candidateReport.mint!==MINT||base.mint!==MINT)throw new Error("Mint mismatch");
const parsed=new Map();
function load(file,batch=false){
 const d=JSON.parse(fs.readFileSync(file,"utf8"));
 if(d.version!==1||d.mint!==MINT||!Array.isArray(d.transactions))throw new Error("Invalid "+file);
 for(const tx of d.transactions)if(tx.signature&&(!parsed.has(tx.signature)||batch))parsed.set(tx.signature,tx);
}
load(BASE);
const batchFiles=fs.readdirSync(".").filter(x=>x.startsWith("trade-attribution-parsed-batch-")&&x.endsWith(".json")).sort();
for(const f of batchFiles)load(f,true);
const candidateBySig=new Map((candidateReport.transactions||[]).map(x=>[x.signature,x]));
const groups=[
 ["limit-order",labels=>labels.some(x=>/ExecuteLimitOrder|PlaceTakeOrder|FulfillOrderViaRouteSwap|CloseOrder/i.test(x))],
 ["dex-router",labels=>labels.some(x=>/SwapByDexRouter|SwapTobV3|SwapTobWithReceiver|SwapTobEnhanced/i.test(x))],
 ["jupiter-route",labels=>labels.some(x=>/MultiHopJupiter|SharedAccountsRoute|RouteV2|RouteWithTokenLedger/i.test(x))],
 ["pumpfun-style",labels=>labels.some(x=>/BuyV3|SellV3|Swap2WithDestination|CreateCoinAndBuy/i.test(x))],
 ["buy-quote-route",labels=>labels.some(x=>/BuyExactQuoteIn|BuyExactSolIn/i.test(x))],
 ["sell-route",labels=>labels.some(x=>/SellV2|SellExactIn|Usd1Sell/i.test(x))],
 ["flash-route",labels=>labels.some(x=>/FlashPreSwap|FlashPostSwap|FlashSwapStart|FlashSwapFinish/i.test(x))],
 ["other-routed",labels=>labels.length>0]
];
const eligible=[];
for(const [signature,c] of candidateBySig){
 const tx=parsed.get(signature);if(!tx)continue;
 if(c.classification!=="single-owner-routed-through-no-net-delta")continue;
 const p=(c.participantEvidence||[]).find(x=>BigInt(x.deltaRaw||"0")===0n&&BigInt(x.incomingRaw||"0")>0n&&BigInt(x.incomingRaw||"0")===BigInt(x.outgoingRaw||"0")&&x.signer&&x.transferAuthority&&x.sourceOwner&&x.destinationOwner);
 if(!p)continue;
 eligible.push({signature,c,tx,participant:p,labels:tx.swapInstructionLabels||[]});
}
eligible.sort((a,b)=>(a.tx.slot||0)-(b.tx.slot||0));
const selected=[],used=new Set();
for(const [group,match] of groups){
 const found=eligible.find(x=>!used.has(x.signature)&&match(x.labels));
 if(found){selected.push({...found,group});used.add(found.signature);}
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
 const raw=await rpc("getTransaction",[pick.signature,{encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]);
 if(!raw){samples.push({signature:pick.signature,group:pick.group,error:"not-found"});continue;}
 const msg=raw.transaction?.message||{},keys=(msg.accountKeys||[]).map(x=>typeof x==="string"?x:x.pubkey);
 const pre=(raw.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT),post=(raw.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
 const ownerByAccount=new Map([...pre,...post].map(x=>[keys[x.accountIndex],x.owner||null]));
 const before=new Map(),after=new Map();
 for(const x of pre)if(x.owner)before.set(x.owner,(before.get(x.owner)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));
 for(const x of post)if(x.owner)after.set(x.owner,(after.get(x.owner)||0n)+BigInt(x.uiTokenAmount?.amount||"0"));
 const ownerDeltas=[...new Set([...before.keys(),...after.keys()])].map(owner=>({owner,deltaRaw:((after.get(owner)||0n)-(before.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
 const transfers=[];
 const add=(ix,outerIndex,innerIndex)=>{
  const info=ix.parsed?.info||{};
  if(!["transfer","transferChecked"].includes(ix.parsed?.type||"")||info.mint!==MINT)return;
  transfers.push({outerIndex,outerProgramId:msg.instructions?.[outerIndex]?.programId||null,
   innerIndex,program:ix.program||null,programId:ix.programId||null,
   type:ix.parsed.type,stackHeight:ix.stackHeight??null,authority:info.authority||null,
   source:info.source||null,sourceOwner:ownerByAccount.get(info.source)||null,
   destination:info.destination||null,destinationOwner:ownerByAccount.get(info.destination)||null,
   amountRaw:String(info.tokenAmount?.amount??info.amount??"")});
 };
 (msg.instructions||[]).forEach((ix,i)=>add(ix,i,null));
 for(const g of raw.meta?.innerInstructions||[]) (g.instructions||[]).forEach((ix,i)=>add(ix,g.index,i));
 const wallet=pick.participant.wallet;
 samples.push({
  signature:pick.signature,group:pick.group,slot:raw.slot,feePayer:keys[0]||null,
  signers:(msg.accountKeys||[]).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
  candidateWallet:wallet,candidateEvidence:pick.participant,
  existingClassification:pick.c.classification,existingConfidence:pick.c.confidence,
  transactionLabels:pick.labels,outerInstructions:(msg.instructions||[]).map((ix,index)=>({index,program:ix.program||null,programId:ix.programId||null,type:ix.parsed?.type||null})),
  ownerDeltas,tokenTransfers:transfers,executionLogs:raw.meta?.logMessages||[]
 });
 await sleep(400);
}
const report={version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Select one zero-net, equal-gross-flow participant with signer and transfer-authority evidence from each available instruction family; freshly retrieve finalized transaction data and map PUNCH transfers to actual token-account owners and invocation logs. Sample is for validation only.",
 source:{candidateFile:CANDIDATES,baseFile:BASE,batchFiles,eligibleRoutedThroughCandidates:eligible.length},
 summary:{eligibleRoutedThroughCandidates:eligible.length,selectedGroups:selected.map(x=>x.group),selected:selected.length,found:samples.filter(x=>!x.error).length,missing:samples.filter(x=>x.error).length},
 samples};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 47 instruction-path sample:",JSON.stringify(report.summary));
console.log("Wrote",OUTPUT);
