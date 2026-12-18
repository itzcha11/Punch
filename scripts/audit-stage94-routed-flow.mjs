import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT="trade-attribution-row-level-dataset.json";
const data=JSON.parse(fs.readFileSync(INPUT,"utf8"));
if(data.mint!==MINT||data.rows?.length!==12832||data.summary?.parsedEvidenceCoverage!==12832)throw Error("Complete row-level input validation failed");
const targets=data.rows.filter(x=>x.attributionStatus==="unresolved-routed-through-no-net-delta");
if(targets.length!==6350)throw Error("Expected 6,350 routed-through rows, found "+targets.length);
const targetBySig=new Map(targets.map(x=>[x.signature,x]));
const results=new Map();
const files=fs.readdirSync(".").filter(x=>/^trade-attribution-parsed-batch-.*\.json$/.test(x)).sort();
if(files.length<17)throw Error("Expected all parsed batch files; found "+files.length);
function labelsByProgram(logs){
 const stack=[],map=new Map();
 for(const line of logs||[]){
  const invoke=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \[(\d+)\]/);
  if(invoke){const depth=Number(invoke[2]);stack.length=Math.max(0,depth-1);stack[depth-1]=invoke[1];continue}
  const label=line.match(/^Program log: Instruction:\s*([A-Za-z0-9_]+)/i);
  if(label){const id=stack[stack.length-1];if(id){if(!map.has(id))map.set(id,[]);map.get(id).push(label[1])}continue}
  const ended=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);
  if(ended){const idx=stack.lastIndexOf(ended[1]);if(idx>=0)stack.length=idx}
 }
 return map;
}
const isSwapLabel=n=>/(buy|sell|swap)/i.test(n)&&!/(liquidity|claim|withdraw|deposit|fee|close|initialize)/i.test(n);
let parsedCount=0;
for(const file of files){
 const batch=JSON.parse(fs.readFileSync(file,"utf8"));
 if(batch.version!==1||batch.mint!==MINT||!Array.isArray(batch.transactions))throw Error("Invalid batch "+file);
 for(const tx of batch.transactions){
  const row=targetBySig.get(tx.signature);if(!row)continue;
  if(results.has(tx.signature))throw Error("Duplicate parsed target "+tx.signature);
  const routed=row.routedWallets||[],edges=row.punchTransfers||[],labels=labelsByProgram(tx.logMessages||[]);
  const ixList=[];
  for(let i=0;i<(tx.instructions||[]).length;i++){const ix=tx.instructions[i];ixList.push({programId:ix.programId,accounts:ix.accounts||[],topLevel:true,index:i})}
  for(const group of tx.innerInstructions||[])for(let i=0;i<(group.instructions||[]).length;i++){const ix=group.instructions[i];ixList.push({programId:ix.programId,accounts:ix.accounts||[],topLevel:false,index:group.index})}
  const dexIxs=ixList.filter(ix=>ix.programId&&labels.has(ix.programId)&&labels.get(ix.programId).some(isSwapLabel)&&ix.accounts.includes(MINT));
  const walletResults=[];
  for(const w of routed){
   const wallet=w.wallet;
   const relevant=edges.filter(e=>e.sourceOwner===wallet||e.destinationOwner===wallet);
   const matched=[];
   for(const edge of relevant){
    const direction=edge.destinationOwner===wallet?"buy":edge.sourceOwner===wallet?"sell":null;
    if(!direction||BigInt(edge.amountRaw||"0")<=0n)continue;
    const ixMatches=dexIxs.filter(ix=>ix.accounts.includes(edge.sourceTokenAccount)&&ix.accounts.includes(edge.destinationTokenAccount)&&(ix.accounts.includes(wallet)||edge.authority===wallet));
    if(ixMatches.length)matched.push({direction,amountRaw:String(edge.amountRaw),sourceTokenAccount:edge.sourceTokenAccount,destinationTokenAccount:edge.destinationTokenAccount,authority:edge.authority,sourceOwner:edge.sourceOwner,destinationOwner:edge.destinationOwner,dexMatches:ixMatches.map(ix=>({programId:ix.programId,labels:labels.get(ix.programId),topLevel:ix.topLevel,index:ix.index}))});
   }
   const buyRaw=matched.filter(x=>x.direction==="buy").reduce((n,x)=>n+BigInt(x.amountRaw),0n);
   const sellRaw=matched.filter(x=>x.direction==="sell").reduce((n,x)=>n+BigInt(x.amountRaw),0n);
   walletResults.push({wallet,expectedIncomingRaw:String(w.incomingRaw),expectedOutgoingRaw:String(w.outgoingRaw),netDeltaRaw:String(w.netDeltaRaw),signer:!!w.signer,transferAuthority:!!w.transferAuthority,matchedLegs:matched,buyLegCount:matched.filter(x=>x.direction==="buy").length,sellLegCount:matched.filter(x=>x.direction==="sell").length,buyAmountRaw:buyRaw.toString(),sellAmountRaw:sellRaw.toString(),fullIncomingCoverage:buyRaw===BigInt(w.incomingRaw||"0"),fullOutgoingCoverage:sellRaw===BigInt(w.outgoingRaw||"0")});
  }
  walletResults.forEach(w=>{w.fullFlowCoverage=w.fullIncomingCoverage&&w.fullOutgoingCoverage});
  results.set(tx.signature,{signature:tx.signature,slot:row.slot,blockTime:row.blockTime,sourceClassification:row.sourceClassification,routedWallets:walletResults,dexInstructions:dexIxs.map(ix=>({programId:ix.programId,labels:labels.get(ix.programId),topLevel:ix.topLevel,index:ix.index,accounts:ix.accounts.length})),swapInstructionLabels:tx.swapInstructionLabels||[],parsedEvidenceFile:file});
  parsedCount++;
 }
}
if(parsedCount!==targets.length)throw Error("Parsed routed-through coverage mismatch: "+parsedCount+"/"+targets.length);
const txs=[...results.values()];
const walletRows=txs.flatMap(t=>t.routedWallets);
const withLeg=walletRows.filter(w=>w.matchedLegs.length>0);
const full=walletRows.filter(w=>w.fullFlowCoverage&&w.matchedLegs.length>0);
const both=walletRows.filter(w=>w.buyLegCount>0&&w.sellLegCount>0);
const programCounts={};
for(const w of walletRows)for(const leg of w.matchedLegs)for(const ix of leg.dexMatches)for(const label of ix.labels){const k=ix.programId+":"+label;programCounts[k]=(programCounts[k]||0)+1}
const sum=(key)=>walletRows.reduce((n,w)=>n+BigInt(w[key]||"0"),0n);
const summary={targetTransactions:targets.length,parsedTransactions:parsedCount,routedWalletRows:walletRows.length,withAtLeastOneDexMatchedPunchLeg:withLeg.length,withFullIncomingAndOutgoingCoverage:full.length,withBothBuyAndSellLegs:both.length,buyLegs:walletRows.reduce((n,w)=>n+w.buyLegCount,0),sellLegs:walletRows.reduce((n,w)=>n+w.sellLegCount,0),buyTokens:Number(sum("buyAmountRaw"))/1e6,sellTokens:Number(sum("sellAmountRaw"))/1e6,productionChanges:0};
fs.writeFileSync("trade-attribution-stage94-routed-flow-audit.json",JSON.stringify({version:1,mint:MINT,scope:"Exploratory gross-flow attribution for the 6,350 zero-net routed-through transactions. Not added to verified ledger. No production data changed.",method:"Reuse the complete Helius parsed transaction batches. For each routed wallet, match its PUNCH transfer source/destination token-account pair to a decoded top-level or inner DEX instruction that includes the PUNCH mint and has a buy/sell/swap label. Classify incoming PUNCH as buy and outgoing PUNCH as sell, and require full flow coverage before considering any leg for a future ledger.",source:{datasetRows:data.rows.length,parsedBatchFiles:files},summary,programInstructionCounts:Object.fromEntries(Object.entries(programCounts).sort((a,b)=>b[1]-a[1])),transactions:txs},null,2));
console.log("Stage 94 routed-flow audit",JSON.stringify(summary,null,2));
console.log("Top DEX instruction labels",JSON.stringify(Object.entries(programCounts).sort((a,b)=>b[1]-a[1]).slice(0,30),null,2));
