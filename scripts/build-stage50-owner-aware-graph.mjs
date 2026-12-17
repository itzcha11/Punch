import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED="trade-attribution-unresolved.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const OUTPUT="trade-attribution-stage50-full-owner-aware-graph.json";
const manifest=JSON.parse(fs.readFileSync(UNRESOLVED,"utf8"));
const base=JSON.parse(fs.readFileSync(BASE,"utf8"));
const candidateReport=JSON.parse(fs.readFileSync(CANDIDATES,"utf8"));
for(const d of [manifest,base,candidateReport])if(d.mint!==MINT)throw new Error("Input mint mismatch");
const parsed=new Map();
function load(file,isBatch=false){
 const d=JSON.parse(fs.readFileSync(file,"utf8"));
 if(d.version!==1||d.mint!==MINT||!Array.isArray(d.transactions))throw new Error("Invalid parsed file "+file);
 for(const tx of d.transactions)if(tx.signature&&(!parsed.has(tx.signature)||isBatch))parsed.set(tx.signature,{tx,file});
}
load(BASE);
const batchFiles=fs.readdirSync(".").filter(x=>x.startsWith("trade-attribution-parsed-batch-")&&x.endsWith(".json")).sort();
for(const f of batchFiles)load(f,true);
const candidateBySig=new Map((candidateReport.transactions||[]).map(x=>[x.signature,x]));
function sumOwners(rows){
 const m=new Map();
 for(const x of rows||[])if(x.owner)m.set(x.owner,(m.get(x.owner)||0n)+BigInt(x.amount??"0"));
 return m;
}
function deltas(preRows,postRows){
 const pre=sumOwners(preRows),post=sumOwners(postRows);
 return [...new Set([...pre.keys(),...post.keys()])].map(owner=>({owner,deltaRaw:((post.get(owner)||0n)-(pre.get(owner)||0n)).toString()}))
  .filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
}
function normalize(rows){
 return (rows||[]).map(x=>({owner:x.owner,deltaRaw:BigInt(x.deltaRaw).toString()}))
  .filter(x=>x.deltaRaw!=="0").sort((a,b)=>a.owner.localeCompare(b.owner));
}
const transactions=[];
const counts={expected:(manifest.unresolved||[]).length,parsedUnique:parsed.size,candidateUnique:candidateBySig.size,
 missingParsed:0,missingCandidates:0,inspected:0,totalPunchTransferEdges:0,
 endpointsBeforeInitialization:0,endpointsAfterInitialization:0,endpointsResolvedByInitialization:0,
 transactionsWithTransientOwnerResolution:0,ownerResolutionConflicts:0,
 ownerDeltaMismatches:0,transactionsWithEqualGrossFlow:0,signerAndAuthorityEqualGrossParticipants:0,
 signerAndAuthorityZeroNetParticipants:0};
const classificationCounts={},routeLabelCounts={},directionLabelCounts={};
for(const item of manifest.unresolved||[]){
 const found=parsed.get(item.signature);if(!found){counts.missingParsed++;continue;}
 const tx=found.tx,c=candidateBySig.get(item.signature);if(!c){counts.missingCandidates++;continue;}
 if(!Array.isArray(tx.prePunchBalances)||!Array.isArray(tx.postPunchBalances)){counts.missingParsed++;continue;}
 counts.inspected++;
 const ownerByAccount=new Map(),ownerSource=new Map(),mintByAccount=new Map(),conflicts=[];
 function setOwner(account,owner,source,mint){
  if(!account||!owner)return;
  if(mint)mintByAccount.set(account,mint);
  const previous=ownerByAccount.get(account);
  if(previous&&previous!==owner){
   conflicts.push({account,previousOwner:previous,previousSource:ownerSource.get(account),newOwner:owner,newSource:source});
   if(ownerSource.get(account)==="pre-post-balance")return;
   if(source!=="pre-post-balance")return;
  }
  ownerByAccount.set(account,owner);ownerSource.set(account,source);
 }
 for(const x of [...tx.prePunchBalances,...tx.postPunchBalances]){
  if(x.account&&x.owner){setOwner(x.account,x.owner,"pre-post-balance",MINT);mintByAccount.set(x.account,MINT);}
 }
 const balanceOwnerByAccount=new Map(ownerByAccount);
 const all=[];
 (tx.instructions||[]).forEach((ix,i)=>all.push({ix,outerIndex:i,innerIndex:null}));
 for(const g of tx.innerInstructions||[])(g.instructions||[]).forEach((ix,i)=>all.push({ix,outerIndex:g.index,innerIndex:i}));
 const initAccounts=[];
 for(const x of all){
  const ix=x.ix,info=ix.parsed?.info||{},type=ix.parsed?.type||"";
  if(/^(initializeAccount|initializeAccount2|initializeAccount3)$/i.test(type)&&info.mint===MINT&&info.account&&info.owner){
   setOwner(info.account,info.owner,"token-account-initialize",MINT);
   initAccounts.push(info.account);
  }
  if(ix.program==="spl-associated-token-account"&&/^(create|createIdempotent)$/i.test(type)&&info.mint===MINT&&info.account&&info.wallet){
   setOwner(info.account,info.wallet,"associated-token-account-create",MINT);
   initAccounts.push(info.account);
  }
 }
 const transfers=[],flow=new Map(),authorities=new Set();
 const endpointCount=0;
 for(const x of all){
  const ix=x.ix,info=ix.parsed?.info||{},type=ix.parsed?.type||"";
  if(!["transfer","transferChecked"].includes(type))continue;
  const source=info.source||null,destination=info.destination||null;
  const mint=info.mint||mintByAccount.get(source)||mintByAccount.get(destination)||null;
  if(mint!==MINT)continue;
  const amount=BigInt(info.tokenAmount?.amount??info.amount??"0");
  const sourceOwner=ownerByAccount.get(source)||null,destinationOwner=ownerByAccount.get(destination)||null;
  const edge={outerIndex:x.outerIndex,innerIndex:x.innerIndex,
   outerProgramId:tx.instructions?.[x.outerIndex]?.programId||null,
   program:ix.program||null,programId:ix.programId||null,type,
   stackHeight:ix.stackHeight??null,authority:info.authority||null,
   source,sourceOwner,sourceOwnerResolution:ownerSource.get(source)||null,
   destination,destinationOwner,destinationOwnerResolution:ownerSource.get(destination)||null,
   amountRaw:amount.toString()};
  transfers.push(edge);
  if(info.authority)authorities.add(info.authority);
  if(sourceOwner){const v=flow.get(sourceOwner)||{incoming:0n,outgoing:0n};v.outgoing+=amount;flow.set(sourceOwner,v);}
  if(destinationOwner){const v=flow.get(destinationOwner)||{incoming:0n,outgoing:0n};v.incoming+=amount;flow.set(destinationOwner,v);}
 }
 const ownerDeltas=deltas(tx.prePunchBalances,tx.postPunchBalances);
 if(JSON.stringify(ownerDeltas)!==JSON.stringify(normalize(tx.ownerDeltas)))counts.ownerDeltaMismatches++;
 const signers=new Set(tx.signers||[]),ataWallets=new Set();
 for(const x of all){
  const info=x.ix.parsed?.info||{},type=x.ix.parsed?.type||"";
  if(x.ix.program==="spl-associated-token-account"&&/^(create|createIdempotent)$/i.test(type)&&info.mint===MINT&&info.wallet)ataWallets.add(info.wallet);
 }
 const equalFlowParticipants=[];
 for(const [owner,v] of flow){
  if(v.incoming<=0n||v.outgoing<=0n||v.incoming!==v.outgoing)continue;
  const net=BigInt(ownerDeltas.find(x=>x.owner===owner)?.deltaRaw||"0");
  const participant={owner,incomingRaw:v.incoming.toString(),outgoingRaw:v.outgoing.toString(),
   netDeltaRaw:net.toString(),signer:signers.has(owner),transferAuthority:authorities.has(owner),
   ataWallet:ataWallets.has(owner)};
  equalFlowParticipants.push(participant);
  if(participant.signer&&participant.transferAuthority){counts.signerAndAuthorityEqualGrossParticipants++;if(net===0n)counts.signerAndAuthorityZeroNetParticipants++;}
 }
 if(equalFlowParticipants.length)counts.transactionsWithEqualGrossFlow++;
 const beforeUnknown=transfers.reduce((n,e)=>n+
  (!balanceOwnerByAccount.get(e.source)?1:0)+(!balanceOwnerByAccount.get(e.destination)?1:0),0);
 const afterUnknown=transfers.reduce((n,e)=>n+(!e.sourceOwner?1:0)+(!e.destinationOwner?1:0),0);
 counts.totalPunchTransferEdges+=transfers.length;
 counts.endpointsBeforeInitialization+=beforeUnknown;
 counts.endpointsAfterInitialization+=afterUnknown;
 counts.endpointsResolvedByInitialization+=transfers.reduce((n,e)=>n+
  (e.sourceOwner&&e.sourceOwnerResolution!=="pre-post-balance"?1:0)+
  (e.destinationOwner&&e.destinationOwnerResolution!=="pre-post-balance"?1:0),0);
 if(initAccounts.length)counts.transactionsWithTransientOwnerResolution++;
 counts.ownerResolutionConflicts+=conflicts.length;
 const classification=c.classification||"unknown";classificationCounts[classification]=(classificationCounts[classification]||0)+1;
 const labels=tx.swapInstructionLabels||[];
 for(const label of labels)routeLabelCounts[label]=(routeLabelCounts[label]||0)+1;
 const hasBuy=labels.some(x=>/^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x));
 const hasSell=labels.some(x=>/^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x));
 const dir=hasBuy&&hasSell?"mixed":hasBuy?"buy":hasSell?"sell":"unknown";
 directionLabelCounts[dir]=(directionLabelCounts[dir]||0)+1;
 transactions.push({signature:item.signature,sourceFile:found.file,classification,confidence:c.confidence||"unknown",
  candidateDirection:c.direction||"unknown",labels,signers:[...signers],ataWallets:[...ataWallets],
  suggestedWallet:c.suggestedWallet||null,ownerCandidates:c.ownerCandidates||[],
  correctedOwnerDeltas:ownerDeltas,ownerResolutionConflicts:conflicts,
  transfers,equalFlowParticipants});
}
const report={version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Full offline owner-aware graph for every saved unresolved transaction. Account owners are sourced from pre/post PUNCH balances and enriched from PUNCH-mint token-account initialization/ATA creation instructions. Owner deltas are recomputed by summing all token accounts per owner using BigInt. This is evidence preparation, not production attribution.",
 source:{unresolvedFile:UNRESOLVED,baseFile:BASE,candidateFile:CANDIDATES,batchFiles},
 summary:{...counts,coverageComplete:counts.missingParsed===0&&counts.missingCandidates===0&&counts.inspected===counts.expected,
  classificationCounts,directionLabelCounts,routeLabelCounts},
 transactions};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 50 full owner-aware graph:",JSON.stringify(report.summary));
console.log("Wrote",OUTPUT);
if(!report.summary.coverageComplete)throw new Error("Full unresolved owner-aware graph has coverage gaps");
