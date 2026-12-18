import fs from "node:fs";
const audit=JSON.parse(fs.readFileSync("input/stage94/trade-attribution-stage94-routed-flow-audit.json","utf8"));
const partial=audit.transactions.flatMap(t=>t.routedWallets.filter(w=>w.matchedLegs.length&&!w.fullFlowCoverage).map(w=>({signature:t.signature,wallet:w.wallet,slot:t.slot,matchedLegs:w.matchedLegs,expectedIncomingRaw:w.expectedIncomingRaw,expectedOutgoingRaw:w.expectedOutgoingRaw,buyAmountRaw:w.buyAmountRaw,sellAmountRaw:w.sellAmountRaw,fullIncomingCoverage:w.fullIncomingCoverage,fullOutgoingCoverage:w.fullOutgoingCoverage})));
if(partial.length!==23)throw new Error("Expected 23 partial wallet rows; got "+partial.length);
const targets=new Map(partial.map(x=>[x.signature,x]));
const files=fs.readdirSync(".").filter(x=>/^trade-attribution-parsed-batch-.*\.json$/.test(x)).sort();
const findings=[];
for(const file of files){
 const batch=JSON.parse(fs.readFileSync(file,"utf8"));
 for(const tx of batch.transactions||[]){
  const p=targets.get(tx.signature);if(!p)continue;
  const instructions=[...(tx.instructions||[]).map((ix,i)=>({...ix,topLevel:true,index:i})),...(tx.innerInstructions||[]).flatMap(g=>(g.instructions||[]).map((ix,i)=>({...ix,topLevel:false,index:g.index,innerIndex:i})))];
  const transfers=(tx.tokenTransfers||[]).filter(x=>x.mint===audit.mint&&(x.fromUserAccount===p.wallet||x.toUserAccount===p.wallet||x.authority===p.wallet));
  const programLogs=(tx.logMessages||[]).filter(x=>/Instruction:|Program log:|invoke \[|success|failed/i.test(x));
  findings.push({...p,transactionKeys:Object.keys(tx),slot:tx.slot,blockTime:tx.blockTime,signatures:tx.signatures,feePayer:tx.feePayer,signers:tx.accountKeys?.filter(x=>x.signer).map(x=>x.pubkey),tokenTransfers:transfers,allInstructionSummary:instructions.map(ix=>({programId:ix.programId,parsedType:ix.parsed?.type||null,parsedInfo:ix.parsed?.info||null,topLevel:ix.topLevel,index:ix.index,innerIndex:ix.innerIndex,accounts:ix.accounts||null})),swapInstructionLabels:tx.swapInstructionLabels||[],programLogs});
  targets.delete(tx.signature);
 }
}
if(targets.size)throw new Error("Could not find "+targets.size+" partial transactions in parsed batches");
const grouped={};
for(const f of findings){const key=(f.fullIncomingCoverage?"incoming-covered":"incoming-missing")+" / "+(f.fullOutgoingCoverage?"outgoing-covered":"outgoing-missing");grouped[key]=(grouped[key]||0)+1;}
fs.writeFileSync("trade-attribution-stage98-partial-flow-diagnosis.json",JSON.stringify({version:1,mint:audit.mint,summary:{partialWalletRows:findings.length,transactions:new Set(findings.map(x=>x.signature)).size,uniqueWallets:new Set(findings.map(x=>x.wallet)).size,coverageGroups:grouped,productionChanges:0},findings},null,2));
console.log("Stage 98 partial-flow diagnosis",JSON.stringify({partialWalletRows:findings.length,transactions:new Set(findings.map(x=>x.signature)).size,uniqueWallets:new Set(findings.map(x=>x.wallet)).size,coverageGroups:grouped},null,2));
