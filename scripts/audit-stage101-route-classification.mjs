import fs from "node:fs";
const a=JSON.parse(fs.readFileSync("input/stage100/trade-attribution-stage100-wallet-balance-reconciliation.json","utf8"));
const b=JSON.parse(fs.readFileSync("input/stage98/trade-attribution-stage98-partial-flow-diagnosis.json","utf8"));
if(a.findings.length!==23||b.findings.length!==23)throw new Error("Expected 23 Stage 98/100 records");
const bySig=new Map(b.findings.map(x=>[x.signature,x]));
const results=[];
for(const x of a.findings){
 const raw=bySig.get(x.signature);if(!raw)throw new Error("Missing Stage 98 record "+x.signature);
 const top=new Map(raw.allInstructionSummary.filter(i=>i.topLevel).map(i=>[i.index,i.programId]));
 const internal=x.transfers.filter(t=>t.sourceOwner===x.wallet&&t.destinationOwner===x.wallet);
 const incoming=x.transfers.filter(t=>t.sourceOwner!==x.wallet&&t.destinationOwner===x.wallet);
 const outgoing=x.transfers.filter(t=>t.sourceOwner===x.wallet&&t.destinationOwner!==x.wallet);
 const sum=arr=>arr.reduce((n,t)=>n+BigInt(t.amountRaw),0n);
 const inRaw=sum(incoming),outRaw=sum(outgoing),internalRaw=sum(internal);
 const parentPrograms=[...new Set(x.transfers.map(t=>top.get(t.parentIndex)).filter(Boolean))];
 results.push({signature:x.signature,wallet:x.wallet,signerMatch:x.signerMatch,successful:x.success,internalTransferCount:internal.length,internalRaw:internalRaw.toString(),externalIncomingCount:incoming.length,externalIncomingRaw:inRaw.toString(),externalOutgoingCount:outgoing.length,externalOutgoingRaw:outRaw.toString(),externalFlowBalances:inRaw===outRaw,netExternalDeltaRaw:(inRaw-outRaw).toString(),stage94ExpectedIncomingRaw:x.expectedIncomingRaw,stage94ExpectedOutgoingRaw:x.expectedOutgoingRaw,routeTopLevelPrograms:parentPrograms,classification:internal.length?"wallet-internal token-account movement plus external routing":inRaw===outRaw?"balanced external pass-through; no net PUNCH retained":"unbalanced external flow; needs deeper route trace",incoming,outgoing,internal});
}
const summary={transactions:results.length,balancedExternalPassThrough:results.filter(x=>x.classification==="balanced external pass-through; no net PUNCH retained").length,withInternalTokenAccountMovement:results.filter(x=>x.internalTransferCount>0).length,externalFlowsBalanced:results.filter(x=>x.externalFlowBalances).length,unbalancedExternalFlow:results.filter(x=>!x.externalFlowBalances).length,productionChanges:0};
fs.writeFileSync("trade-attribution-stage101-route-classification.json",JSON.stringify({version:1,mint:a.mint,scope:"Investigation only. Classifies Stage 98/100 PUNCH transfer legs by actual source/destination token-account owner; no production changes.",summary,transactions:results},null,2));
console.log("Stage 101 route classification",JSON.stringify(summary,null,2));
if(summary.unbalancedExternalFlow)throw new Error("Some external wallet flows remain unbalanced");
