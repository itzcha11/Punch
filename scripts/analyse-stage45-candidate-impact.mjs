import fs from "node:fs";

const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED="trade-attribution-unresolved.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const OUTPUT="trade-attribution-stage45-candidate-impact.json";
const manifest=JSON.parse(fs.readFileSync(UNRESOLVED,"utf8"));
const base=JSON.parse(fs.readFileSync(BASE,"utf8"));
const candidateReport=JSON.parse(fs.readFileSync(CANDIDATES,"utf8"));
for(const d of [manifest,base,candidateReport]) if(d.version==null||d.mint!==MINT) throw new Error("Input version or mint mismatch");
const parsed=new Map();
function load(file,batch=false){
 const d=JSON.parse(fs.readFileSync(file,"utf8"));
 if(d.version!==1||d.mint!==MINT||!Array.isArray(d.transactions)) throw new Error("Invalid "+file);
 for(const tx of d.transactions) if(tx.signature&&(!parsed.has(tx.signature)||batch)) parsed.set(tx.signature,{tx,file});
}
load(BASE);
const batchFiles=fs.readdirSync(".").filter(x=>x.startsWith("trade-attribution-parsed-batch-")&&x.endsWith(".json")).sort();
for(const f of batchFiles) load(f,true);
const candidates=new Map((candidateReport.transactions||[]).map(x=>[x.signature,x]));
function aggregate(rows){
 const m=new Map();
 for(const r of rows||[]) if(r.owner) m.set(r.owner,(m.get(r.owner)||0n)+BigInt(r.amount??"0"));
 return m;
}
function deltaRows(tx){
 const pre=aggregate(tx.prePunchBalances),post=aggregate(tx.postPunchBalances);
 return [...new Set([...pre.keys(),...post.keys()])].map(owner=>({owner,deltaRaw:((post.get(owner)||0n)-(pre.get(owner)||0n)).toString()})).filter(x=>x.deltaRaw!=="0");
}
function normalized(rows){
 return (rows||[]).map(x=>({owner:x.owner,deltaRaw:BigInt(x.deltaRaw).toString()})).filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
}
const mismatches=[],duplicateCases=[],classificationCounts={},confidenceCounts={},directionCounts={};
const newOwnerCounts={},newOwnersAlsoCounterparty={},transferFlowCounts={};
let matched=0,missing=0,missingCandidate=0,inspected=0;
for(const item of manifest.unresolved||[]){
 const found=parsed.get(item.signature); if(!found){missing++;continue;}
 const tx=found.tx; if(!Array.isArray(tx.prePunchBalances)||!Array.isArray(tx.postPunchBalances)) continue;
 inspected++; matched++;
 const corrected=deltaRows(tx),stored=normalized(tx.ownerDeltas);
 const storedByOwner=new Map(stored.map(x=>[x.owner,x.deltaRaw]));
 const correctedByOwner=new Map(corrected.map(x=>[x.owner,x.deltaRaw]));
 const isMismatch=JSON.stringify(stored) !== JSON.stringify(corrected.sort((a,b)=>a.owner.localeCompare(b.owner)));
 const duplicateOwners=new Set();
 for(const side of [tx.prePunchBalances,tx.postPunchBalances]){
  const counts=new Map();for(const row of side||[])if(row.owner)counts.set(row.owner,(counts.get(row.owner)||0)+1);
  for(const [owner,n] of counts)if(n>1)duplicateOwners.add(owner);
 }
 if(duplicateOwners.size) duplicateCases.push({signature:item.signature,owners:[...duplicateOwners]});
 if(!isMismatch) continue;
 const c=candidates.get(item.signature);
 if(!c){missingCandidate++;continue;}
 const classification=c.classification||"unknown";classificationCounts[classification]=(classificationCounts[classification]||0)+1;
 const confidence=c.confidence||"unknown";confidenceCounts[confidence]=(confidenceCounts[confidence]||0)+1;
 const direction=c.direction||"unknown";directionCounts[direction]=(directionCounts[direction]||0)+1;
 const oldOwners=new Set(c.changedOwners||[]);
 const added=corrected.filter(x=>!oldOwners.has(x.owner));
 for(const x of added)newOwnerCounts[x.owner]=(newOwnerCounts[x.owner]||0)+1;
 const counterparties=new Set((c.programOrPdaCounterparties||[]).map(x=>x.address));
 for(const x of added)if(counterparties.has(x.owner))newOwnersAlsoCounterparty[x.owner]=(newOwnersAlsoCounterparty[x.owner]||0)+1;
 const flows=new Map();
 for(const tr of c.punchTransfers||[]){
  const amount=BigInt(tr.amountRaw||"0");
  if(amount<=0n)continue;
  if(tr.sourceOwner){const v=flows.get(tr.sourceOwner)||{incoming:0n,outgoing:0n};v.outgoing+=amount;flows.set(tr.sourceOwner,v);}
  if(tr.destinationOwner){const v=flows.get(tr.destinationOwner)||{incoming:0n,outgoing:0n};v.incoming+=amount;flows.set(tr.destinationOwner,v);}
 }
 const routed=[...flows].filter(([,v])=>v.incoming>0n&&v.outgoing>0n&&v.incoming===v.outgoing).map(([owner])=>owner);
 if(routed.length)transferFlowCounts.equalGrossInOut=(transferFlowCounts.equalGrossInOut||0)+1;
 mismatches.push({
  signature:item.signature,sourceFile:found.file,classification,confidence,direction,
  previousChangedOwners:[...(c.changedOwners||[])],
  correctedOwnerDeltas:corrected,addedOwners:added.map(x=>x.owner),
  addedOwnersAlreadyClassedAsCounterparty:added.filter(x=>counterparties.has(x.owner)).map(x=>x.owner),
  suggestedWallet:c.suggestedWallet||null,ownerCandidates:c.ownerCandidates||[],
  equalGrossIncomingOutgoingOwners:routed
 });
}
const summary={
 expectedUnresolved:(manifest.unresolved||[]).length,parsedUniqueSignatures:parsed.size,
 matchedExpectedSignatures:matched,missingSignatures:missing,
 inspectedWithBalanceSnapshots:inspected,
 candidateRecordsMissingForMismatches:missingCandidate,
 duplicateOwnerAccountTransactions:duplicateCases.length,
 correctedOwnerDeltaMismatchTransactions:mismatches.length,
 mismatchByExistingClassification:classificationCounts,
 mismatchByExistingConfidence:confidenceCounts,
 mismatchByExistingDirection:directionCounts,
 newOwnerOccurrencesByAddress:newOwnerCounts,
 newOwnersAlreadyKnownAsProgramOrPdaCounterparties:newOwnersAlsoCounterparty,
 transferFlowSignals:transferFlowCounts
};
const report={
 version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Join full parsed evidence to existing candidate evaluation; recompute owner deltas by summing all PUNCH token accounts per owner; quantify candidate-classification impact without selecting new traders.",
 source:{unresolvedFile:UNRESOLVED,baseFile:BASE,candidateFile:CANDIDATES,batchFiles},
 summary,examples:mismatches.slice(0,100),duplicateOwnerExamples:duplicateCases.slice(0,100)
};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 45 corrected-delta impact:",JSON.stringify(summary));
console.log("Wrote",OUTPUT);
if(missing||inspected!==(manifest.unresolved||[]).length||missingCandidate)
 console.log("Coverage gap: do not treat this impact analysis as complete.");
