import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED_FILE = "trade-attribution-unresolved.json";
const BASE_FILE = "trade-attribution-parsed-diagnostics.json";
const OUTPUT = "trade-attribution-stage44-full-owner-audit.json";

const unresolvedSource = JSON.parse(fs.readFileSync(UNRESOLVED_FILE,"utf8"));
const base = JSON.parse(fs.readFileSync(BASE_FILE,"utf8"));
if (unresolvedSource.version !== 1 || unresolvedSource.mint !== MINT ||
    base.version !== 1 || base.mint !== MINT) throw new Error("Input version or mint mismatch");

const bySignature = new Map();
function load(file,isBatch=false) {
  const data=JSON.parse(fs.readFileSync(file,"utf8"));
  if(data.version!==1||data.mint!==MINT||!Array.isArray(data.transactions))
    throw new Error("Invalid parsed evidence file: "+file);
  for(const tx of data.transactions) {
    if(!tx.signature) continue;
    const previous=bySignature.get(tx.signature);
    if(!previous||isBatch) bySignature.set(tx.signature,{tx,file});
  }
}
load(BASE_FILE);
const batchFiles=fs.readdirSync(".").filter(x=>x.startsWith("trade-attribution-parsed-batch-")&&x.endsWith(".json")).sort();
if(!batchFiles.length) throw new Error("No parsed batch evidence files found");
for(const file of batchFiles) load(file,true);

function sumOwners(rows) {
  const sums=new Map(), counts=new Map();
  for(const row of rows||[]) {
    if(!row.owner) continue;
    const amount=BigInt(row.amount??row.uiTokenAmount?.amount??"0");
    sums.set(row.owner,(sums.get(row.owner)||0n)+amount);
    counts.set(row.owner,(counts.get(row.owner)||0)+1);
  }
  return {sums,counts};
}
function mapDelta(preRows,postRows) {
  const pre=sumOwners(preRows),post=sumOwners(postRows);
  const owners=new Set([...pre.sums.keys(),...post.sums.keys()]);
  const deltas=[...owners].map(owner=>({
    owner,deltaRaw:((post.sums.get(owner)||0n)-(pre.sums.get(owner)||0n)).toString()
  })).filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
  const duplicates={
    pre:[...pre.counts].filter(([,n])=>n>1).map(([owner,count])=>({owner,count})),
    post:[...post.counts].filter(([,n])=>n>1).map(([owner,count])=>({owner,count}))
  };
  return {deltas,duplicates};
}
function normalize(rows) {
  return (rows||[]).map(x=>({owner:x.owner,deltaRaw:BigInt(x.deltaRaw).toString()}))
    .filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
}
const expected=unresolvedSource.unresolved||[];
const expectedSet=new Set(expected.map(x=>x.signature).filter(Boolean));
const missing=[],noBalance=[],mismatches=[],duplicateCases=[];
let inspected=0,matched=0,extra=0;
for(const item of expected) {
  const found=bySignature.get(item.signature);
  if(!found) {missing.push(item.signature);continue;}
  matched++;
  const tx=found.tx;
  if(tx.error) {noBalance.push({signature:item.signature,reason:"transaction-error"});continue;}
  if(!Array.isArray(tx.prePunchBalances)||!Array.isArray(tx.postPunchBalances)) {
    noBalance.push({signature:item.signature,reason:"missing-per-account-balance-snapshots"});continue;
  }
  inspected++;
  const computed=mapDelta(tx.prePunchBalances,tx.postPunchBalances);
  const stored=normalize(tx.ownerDeltas);
  if(JSON.stringify(computed.deltas)!==JSON.stringify(stored)) {
    mismatches.push({signature:item.signature,sourceFile:found.file,stored,computed:computed.deltas});
  }
  if(computed.duplicates.pre.length||computed.duplicates.post.length) {
    duplicateCases.push({signature:item.signature,sourceFile:found.file,...computed.duplicates});
  }
}
extra=[...bySignature.keys()].filter(x=>!expectedSet.has(x)).length;
const summary={
  expectedUnresolved:expected.length,parsedUniqueSignatures:bySignature.size,
  matchedExpectedSignatures:matched,missingSignatures:missing.length,
  extraParsedSignatures:extra,inspectedWithBalanceSnapshots:inspected,
  missingBalanceSnapshots:noBalance.length,ownerDeltaMismatches:mismatches.length,
  transactionsWithMultiplePunchAccountsPerOwner:duplicateCases.length,
  complete:missing.length===0&&noBalance.length===0
};
const report={
  version:1,mint:MINT,createdAt:new Date().toISOString(),
  method:"Recompute each owner's PUNCH balance by summing all per-account pre/post balances using BigInt; compare exact non-zero owner deltas against stored values. Batch files override stratified diagnostics for duplicate signatures.",
  source:{unresolvedFile:UNRESOLVED_FILE,baseFile:BASE_FILE,batchFiles},
  summary,missingSignatures:missing,noBalanceSnapshots:noBalance,
  ownerDeltaMismatches:mismatches,duplicateOwnerAccountCases:duplicateCases
};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 44 full owner-balance audit:",JSON.stringify(summary));
console.log("Wrote",OUTPUT);
if(!summary.complete||mismatches.length||duplicateCases.length)
  console.log("Review coverage, mismatch and duplicate-owner detail before treating the audit as complete.");
