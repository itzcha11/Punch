import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is not configured");
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage60-no-owner-authority-sample.json";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) throw new Error("Invalid Stage 54 input");
const parsed = new Map();
function load(file, batch = false) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  if (d.version !== 1 || d.mint !== MINT || !Array.isArray(d.transactions)) throw new Error("Invalid " + file);
  for (const tx of d.transactions) if (tx.signature && (!parsed.has(tx.signature) || batch)) parsed.set(tx.signature, tx);
}
load("trade-attribution-parsed-diagnostics.json");
const batchFiles = fs.readdirSync(".").filter(x => x.startsWith("trade-attribution-parsed-batch-") && x.endsWith(".json")).sort();
for (const file of batchFiles) load(file, true);

function family(labels) {
  if (labels.some(x => /ExecuteLimitOrder|PlaceTakeOrder|FulfillOrderViaRouteSwap|CloseOrder/i.test(x))) return "limit-order";
  if (labels.some(x => /SwapByDexRouter|SwapTobV3|SwapTobWithReceiver|SwapTobEnhanced/i.test(x))) return "dex-router";
  if (labels.some(x => /MultiHopJupiter|SharedAccountsRoute|RouteV2|RouteWithTokenLedger/i.test(x))) return "jupiter-route";
  if (labels.some(x => /BuyV3|SellV3|Swap2WithDestination|CreateCoinAndBuy/i.test(x))) return "pumpfun-style";
  if (labels.some(x => /BuyExactQuoteIn|BuyExactSolIn|SellV2|SellExactIn/i.test(x))) return "quote-swap-route";
  if (labels.some(x => /FlashPreSwap|FlashPostSwap|FlashSwapStart|FlashSwapFinish/i.test(x))) return "flash-route";
  return "other";
}
function direction(labels) {
  const buy = labels.some(x => /^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x));
  const sell = labels.some(x => /^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x));
  return buy && sell ? "mixed" : buy ? "buy-labelled" : sell ? "sell-labelled" : "unlabelled";
}
const eligible = [];
for (const c of report.transactions) {
  if (!["no-oncurve-owner-signer-only","no-oncurve-owner-punch-ata-only","ambiguous-multiple-signers-no-owner"].includes(c.classification)) continue;
  const tx = parsed.get(c.signature);
  if (!tx) continue;
  const labels = tx.swapInstructionLabels || [];
  const authorities = (c.participantEvidence || []).filter(x => x.transferAuthority && (x.signer || x.ataWallet));
  for (const p of authorities) {
    eligible.push({
      candidate: c, parsed: tx, wallet: p.wallet,
      evidenceType: p.signer && p.ataWallet ? "signer+ata-authority" : p.signer ? "signer-authority" : "ata-authority",
      labels, bucket: [p.signer ? "signer-authority" : "ata-authority", family(labels), direction(labels)].join("|")
    });
  }
}
const buckets = new Map();
for (const row of eligible) {
  if (!buckets.has(row.bucket)) buckets.set(row.bucket, []);
  buckets.get(row.bucket).push(row);
}
const keys = [...buckets.keys()].sort();
const selected = [];
let round = 0;
while (selected.length < 40) {
  let added = false;
  for (const key of keys) {
    const rows = buckets.get(key);
    if (rows.length > round && selected.length < 40) { selected.push(rows[round]); added = true; }
  }
  if (!added) break;
}
if (selected.length < 20) throw new Error("Insufficient signer/ATA authority sample");

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function rpc(method, params) {
  let lastError;
  for (let attempt=0;attempt<6;attempt++) {
    try {
      const response = await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(45000)});
      if(!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0,200)}`);
      const json=await response.json(); if(json.error) throw new Error(JSON.stringify(json.error)); return json.result;
    } catch(error) { lastError=error; if(attempt<5) await sleep(Math.min(1000*2**attempt,15000)); }
  }
  throw lastError;
}
const samples=[];
for(const pick of selected) {
  const raw=await rpc("getTransaction",[pick.candidate.signature,{encoding:"jsonParsed",commitment:"finalized",maxSupportedTransactionVersion:1}]);
  if(!raw){samples.push({signature:pick.candidate.signature,error:"not-found"});continue;}
  const message=raw.transaction?.message||{};
  const accountKeys=(message.accountKeys||[]).map(x=>typeof x==="string"?x:x.pubkey);
  const preRows=(raw.meta?.preTokenBalances||[]).filter(x=>x.mint===MINT);
  const postRows=(raw.meta?.postTokenBalances||[]).filter(x=>x.mint===MINT);
  const ownerByAccount=new Map([...preRows,...postRows].map(x=>[accountKeys[x.accountIndex],x.owner||null]));
  const ownerBalances=rows=>{
    const map=new Map();
    for(const row of rows){const owner=row.owner||accountKeys[row.accountIndex]||"unknown";map.set(owner,(map.get(owner)||0n)+BigInt(row.uiTokenAmount?.amount||"0"));}
    return map;
  };
  const pre=ownerBalances(preRows),post=ownerBalances(postRows);
  const owners=new Set([...pre.keys(),...post.keys()]);
  const ownerDeltas=[...owners].map(owner=>({owner,deltaRaw:((post.get(owner)||0n)-(pre.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
  const tokenAccounts=new Map();
  for(const row of preRows){const account=accountKeys[row.accountIndex];tokenAccounts.set(account,{account,owner:row.owner||null,preRaw:String(row.uiTokenAmount?.amount||"0"),postRaw:"0"});}
  for(const row of postRows){const account=accountKeys[row.accountIndex];const v=tokenAccounts.get(account)||{account,owner:row.owner||null,preRaw:"0",postRaw:"0"};v.owner=row.owner||v.owner;v.postRaw=String(row.uiTokenAmount?.amount||"0");tokenAccounts.set(account,v);}
  const walletIndex=accountKeys.indexOf(pick.wallet);
  const walletAccounts=[...tokenAccounts.values()].filter(x=>x.owner===pick.wallet);
  const instructions=[];
  const add=(ix,outerIndex,innerIndex)=>{
    const info=ix.parsed?.info||{};
    if(!["transfer","transferChecked"].includes(ix.parsed?.type||"")||(info.mint!==MINT&&info.tokenAmount?.mint!==MINT))return;
    instructions.push({outerIndex,innerIndex,authority:info.authority||null,
      source:info.source||null,sourceOwner:ownerByAccount.get(info.source)||null,
      destination:info.destination||null,destinationOwner:ownerByAccount.get(info.destination)||null,
      amountRaw:String(info.tokenAmount?.amount??info.amount??"")});
  };
  (message.instructions||[]).forEach((ix,i)=>add(ix,i,null));
  for(const group of raw.meta?.innerInstructions||[])(group.instructions||[]).forEach((ix,i)=>add(ix,group.index,i));
  samples.push({
    signature:pick.candidate.signature,slot:raw.slot,evidenceType:pick.evidenceType,bucket:pick.bucket,
    classification:pick.candidate.classification,confidence:pick.candidate.confidence,
    candidateWallet:pick.wallet,candidateIsSigner:(message.accountKeys||[]).some(x=>typeof x==="object"&&x.pubkey===pick.wallet&&x.signer),
    candidateIsTransferAuthority:instructions.some(x=>x.authority===pick.wallet),
    candidateOwnsPunchTokenAccounts:walletAccounts.length>0,
    candidatePunchTokenAccounts:walletAccounts,
    candidateLamportDelta:walletIndex>=0?String((raw.meta?.postBalances?.[walletIndex]||0)-(raw.meta?.preBalances?.[walletIndex]||0)):null,
    freshNonzeroOwnerDeltas:ownerDeltas,instructions,
    signers:(message.accountKeys||[]).filter(x=>typeof x==="object"&&x.signer).map(x=>x.pubkey),
    labels:pick.labels,routeFamily:family(pick.labels),labelDirection:direction(pick.labels)
  });
  await sleep(250);
}
const found=samples.filter(x=>!x.error);
const output={
 version:1,mint:MINT,createdAt:new Date().toISOString(),
 scope:"fresh-finalized-RPC stratified sample of signer/ATA candidates that also authorize PUNCH transfers in the no-oncurve-owner cohort; checks whether each candidate actually owns a PUNCH token account or only authorizes a transfer; no automatic attribution and no production writes",
 source:{candidateReport:INPUT,parsedBase:"trade-attribution-parsed-diagnostics.json",parsedBatchFiles:batchFiles,eligibleAuthorityInstances:eligible.length},
 summary:{
  eligibleAuthorityInstances:eligible.length,availableBuckets:buckets.size,selectedSample:selected.length,
  foundOnFinalizedRpc:found.length,missingOnFinalizedRpc:samples.length-found.length,
  candidateOwnsPunchTokenAccount:found.filter(x=>x.candidateOwnsPunchTokenAccounts).length,
  candidateDoesNotOwnPunchTokenAccount:found.filter(x=>!x.candidateOwnsPunchTokenAccounts).length,
  candidateIsSigner:found.filter(x=>x.candidateIsSigner).length,
  candidateIsTransferAuthority:found.filter(x=>x.candidateIsTransferAuthority).length,
  byEvidenceType:Object.fromEntries([...new Set(found.map(x=>x.evidenceType))].map(k=>[k,found.filter(x=>x.evidenceType===k).length]))
 },
 samples
};
fs.writeFileSync(OUTPUT,JSON.stringify(output,null,2));
console.log("Stage 60 no-owner authority sample:",JSON.stringify(output.summary,null,2));
console.log("Wrote",OUTPUT);
if(samples.length!==selected.length||samples.some(x=>x.error))throw new Error("Stage 60 finalized RPC sample incomplete");
