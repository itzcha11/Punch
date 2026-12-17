import fs from "node:fs";

const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED="trade-attribution-unresolved.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const OUTPUT="trade-attribution-stage53-corrected-owner-deltas.json";
const manifest=JSON.parse(fs.readFileSync(UNRESOLVED,"utf8"));
const base=JSON.parse(fs.readFileSync(BASE,"utf8"));
const candidateReport=JSON.parse(fs.readFileSync(CANDIDATES,"utf8"));
if(manifest.version!==1||base.version!==1||candidateReport.version!==2||manifest.mint!==MINT||base.mint!==MINT||candidateReport.mint!==MINT)throw new Error("Input version or mint mismatch: expected unresolved/base v1 and candidate report v2 for the same mint");

const parsed=new Map();
function load(file,batch=false){
 const d=JSON.parse(fs.readFileSync(file,"utf8"));
 if(d.version!==1||d.mint!==MINT||!Array.isArray(d.transactions))throw new Error("Invalid parsed evidence: "+file);
 for(const tx of d.transactions)if(tx.signature&&(!parsed.has(tx.signature)||batch))parsed.set(tx.signature,{tx,file});
}
load(BASE);
const batchFiles=fs.readdirSync(".").filter(x=>x.startsWith("trade-attribution-parsed-batch-")&&x.endsWith(".json")).sort();
for(const file of batchFiles)load(file,true);
const candidates=new Map((candidateReport.transactions||[]).map(x=>[x.signature,x]));

function sumSide(rows){
 const amounts=new Map(),accounts=new Map();
 for(const row of rows||[]){
  if(!row.owner)continue;
  const amount=BigInt(row.amount??row.uiTokenAmount?.amount??row.raw??"0");
  amounts.set(row.owner,(amounts.get(row.owner)||0n)+amount);
  if(row.account){
   if(!accounts.has(row.owner))accounts.set(row.owner,new Set());
   accounts.get(row.owner).add(row.account);
  }
 }
 return {amounts,accounts};
}
function compute(tx){
 const pre=sumSide(tx.prePunchBalances),post=sumSide(tx.postPunchBalances);
 const owners=new Set([...pre.amounts.keys(),...post.amounts.keys()]);
 const deltas=[...owners].map(owner=>({
  owner,
  deltaRaw:((post.amounts.get(owner)||0n)-(pre.amounts.get(owner)||0n)).toString()
 })).filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
 return {pre,post,deltas};
}
function normalize(rows){
 return (rows||[]).map(x=>({owner:x.owner,deltaRaw:BigInt(x.deltaRaw).toString()}))
  .filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
}
const summary={
 expected:(manifest.unresolved||[]).length,parsedUnique:parsed.size,inspected:0,missingParsed:0,
 missingBalanceSnapshots:0,storedDeltaMismatches:0,transactionsWithMultiAccountOwners:0,
 mismatchesWithMultiAccountOwners:0,mismatchOwnersWithMultipleAccounts:0,
 mismatchOwnersWithSingleAccount:0,omittedOwners:0,extraOwners:0,changedAmounts:0,
 candidateWalletPresentInCorrectedDelta:0,candidateWalletAbsentFromCorrectedDelta:0
};
const correctedTransactions=[],mismatchExamples=[];
for(const item of manifest.unresolved||[]){
 const found=parsed.get(item.signature);
 if(!found){summary.missingParsed++;continue;}
 const tx=found.tx;
 if(!Array.isArray(tx.prePunchBalances)||!Array.isArray(tx.postPunchBalances)){summary.missingBalanceSnapshots++;continue;}
 summary.inspected++;
 const result=compute(tx),stored=normalize(tx.ownerDeltas),corrected=result.deltas;
 const multiOwners=new Set([
  ...[...result.pre.accounts].filter(([,a])=>a.size>1).map(([o])=>o),
  ...[...result.post.accounts].filter(([,a])=>a.size>1).map(([o])=>o)
 ]);
 if(multiOwners.size)summary.transactionsWithMultiAccountOwners++;
 const storedMap=new Map(stored.map(x=>[x.owner,x.deltaRaw]));
 const correctedMap=new Map(corrected.map(x=>[x.owner,x.deltaRaw]));
 const ownerSet=new Set([...storedMap.keys(),...correctedMap.keys()]);
 const mismatchOwners=[];
 for(const owner of ownerSet){
  const a=storedMap.get(owner),b=correctedMap.get(owner);
  if(a===b)continue;
  mismatchOwners.push(owner);
  if(a===undefined)summary.omittedOwners++;
  else if(b===undefined)summary.extraOwners++;
  else summary.changedAmounts++;
  if(multiOwners.has(owner))summary.mismatchOwnersWithMultipleAccounts++;
  else summary.mismatchOwnersWithSingleAccount++;
 }
 const mismatch=mismatchOwners.length>0;
 if(mismatch){
  summary.storedDeltaMismatches++;
  if(multiOwners.size)summary.mismatchesWithMultiAccountOwners++;
 }
 const candidate=candidates.get(item.signature)||null;
 const suggested=candidate?.suggestedWallet||null;
 if(suggested&&correctedMap.has(suggested))summary.candidateWalletPresentInCorrectedDelta++;
 else if(suggested)summary.candidateWalletAbsentFromCorrectedDelta++;
 correctedTransactions.push({
  signature:item.signature,
  sourceFile:found.file,
  correctedOwnerDeltas:corrected,
  storedOwnerDeltaMismatch:mismatch,
  mismatchedOwners:mismatchOwners,
  multiAccountOwners:[...multiOwners],
  candidate:{classification:candidate?.classification||null,confidence:candidate?.confidence||null,
   direction:candidate?.direction||null,suggestedWallet:suggested,
   suggestedWalletInCorrectedDeltas:!!suggested&&correctedMap.has(suggested),
   ownerCandidates:candidate?.ownerCandidates||[]}
 });
 if(mismatch&&mismatchExamples.length<100)mismatchExamples.push({
  signature:item.signature,storedOwnerDeltas:stored,correctedOwnerDeltas:corrected,
  mismatchedOwners:mismatchOwners,multiAccountOwners:[...multiOwners],
  candidate:correctedTransactions.at(-1).candidate
 });
}
summary.coverageComplete=summary.missingParsed===0&&summary.missingBalanceSnapshots===0&&summary.inspected===summary.expected;
const report={
 version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Recompute exact PUNCH owner deltas by summing every distinct token-account balance per owner with BigInt. Compare with stored diagnostic deltas and correlate discrepancies with owners holding multiple token accounts. This emits corrected evidence only; it does not assign traders or alter production data.",
 sources:{unresolved:UNRESOLVED,base:BASE,candidateFile:CANDIDATES,batchFiles},
 summary,mismatchExamples,transactions:correctedTransactions
};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 53 corrected owner-delta audit:",JSON.stringify(summary));
console.log("Wrote",OUTPUT);
if(!summary.coverageComplete)throw new Error("Stage 53 coverage incomplete");
