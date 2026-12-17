import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const UNRESOLVED="trade-attribution-unresolved.json";
const CANDIDATES="trade-attribution-wallet-candidate-evaluation.json";
const BASE="trade-attribution-parsed-diagnostics.json";
const OUTPUT="trade-attribution-stage46-routed-through-profile.json";
const manifest=JSON.parse(fs.readFileSync(UNRESOLVED,"utf8"));
const candidateReport=JSON.parse(fs.readFileSync(CANDIDATES,"utf8"));
const base=JSON.parse(fs.readFileSync(BASE,"utf8"));
for(const d of [manifest,candidateReport,base])if(d.mint!==MINT)throw new Error("Mint mismatch");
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
const counts={expected:manifest.unresolved?.length||0,parsed:parsed.size,candidates:candidateBySig.size,missingParsed:0,missingCandidate:0};
const classificationCounts={},labelCounts={},directionLabelCounts={},actorEvidenceCounts={};
const examples=[];
let equalFlowTransactions=0,equalFlowWallets=0,signerAuthorityWallets=0,ataWallets=0,programCounterpartyPathWallets=0;
for(const item of manifest.unresolved||[]){
 const tx=parsed.get(item.signature),c=candidateBySig.get(item.signature);
 if(!tx){counts.missingParsed++;continue;}
 if(!c){counts.missingCandidate++;continue;}
 const flows=new Map();
 for(const tr of c.punchTransfers||[]){
  const amount=BigInt(tr.amountRaw||"0");if(amount<=0n)continue;
  if(tr.sourceOwner){const v=flows.get(tr.sourceOwner)||{incoming:0n,outgoing:0n,fromCounterparty:false,toCounterparty:false};v.outgoing+=amount;flows.set(tr.sourceOwner,v);}
  if(tr.destinationOwner){const v=flows.get(tr.destinationOwner)||{incoming:0n,outgoing:0n,fromCounterparty:false,toCounterparty:false};v.incoming+=amount;flows.set(tr.destinationOwner,v);}
 }
 const counterparties=new Set((c.programOrPdaCounterparties||[]).map(x=>x.address));
 const participantByWallet=new Map((c.participantEvidence||[]).map(x=>[x.wallet,x]));
 const equal=[];
 for(const [wallet,v] of flows){
  if(v.incoming<=0n||v.outgoing<=0n||v.incoming!==v.outgoing)continue;
  equalFlowWallets++;
  const p=participantByWallet.get(wallet)||{};
  const evidence={wallet, incomingRaw:v.incoming.toString(),outgoingRaw:v.outgoing.toString(),
   signer:!!p.signer,transferAuthority:!!p.transferAuthority,ataWallet:!!p.ataWallet,
   sourceOwner:!!p.sourceOwner,destinationOwner:!!p.destinationOwner};
  if(evidence.signer&&evidence.transferAuthority)signerAuthorityWallets++;
  if(evidence.ataWallet)ataWallets++;
  const incomingFromCounterparty=(c.punchTransfers||[]).some(x=>x.destinationOwner===wallet&&counterparties.has(x.sourceOwner));
  const outgoingToCounterparty=(c.punchTransfers||[]).some(x=>x.sourceOwner===wallet&&counterparties.has(x.destinationOwner));
  evidence.incomingFromProgramOrPda=incomingFromCounterparty;
  evidence.outgoingToProgramOrPda=outgoingToCounterparty;
  if(incomingFromCounterparty||outgoingToCounterparty)programCounterpartyPathWallets++;
  equal.push(evidence);
 }
 if(!equal.length)continue;
 equalFlowTransactions++;
 const labels=tx.swapInstructionLabels||[];
 const hasBuy=labels.some(x=>/^(Buy|BuyExact|MultiHopJupiterBuy|CreateCoinAndBuy)/i.test(x));
 const hasSell=labels.some(x=>/^(Sell|SellExact|MultiHopJupiterSell|Usd1Sell)/i.test(x));
 const labelDirection=hasBuy&&hasSell?"mixed":hasBuy?"buy-labelled":hasSell?"sell-labelled":"no-direction-label";
 const classification=c.classification||"unknown";
 classificationCounts[classification]=(classificationCounts[classification]||0)+1;
 for(const label of labels)labelCounts[label]=(labelCounts[label]||0)+1;
 directionLabelCounts[labelDirection]=(directionLabelCounts[labelDirection]||0)+1;
 for(const p of equal){
  const key=[p.signer?"signer":"non-signer",p.transferAuthority?"authority":"not-authority",p.ataWallet?"ATA":"no-ATA"].join("/");
  actorEvidenceCounts[key]=(actorEvidenceCounts[key]||0)+1;
 }
 examples.push({signature:item.signature,classification,confidence:c.confidence||"unknown",
  priorDirection:c.direction||"unknown",labels,labelDirection,equalFlowWallets:equal,
  signers:c.signers||[],candidateWallet:c.suggestedWallet||null,
  programOrPdaCounterparties:c.programOrPdaCounterparties||[]});
}
counts.equalGrossInOutTransactions=equalFlowTransactions;
counts.equalGrossInOutWalletInstances=equalFlowWallets;
counts.equalFlowWalletsAlsoSignerAndTransferAuthority=signerAuthorityWallets;
counts.equalFlowWalletsWithATAEvidence=ataWallets;
counts.equalFlowWalletsWithProgramOrPdaTransferPath=programCounterpartyPathWallets;
const report={version:1,mint:MINT,createdAt:new Date().toISOString(),
 method:"Across the complete unresolved set, compute gross PUNCH inflow/outflow per token-account owner from the saved transfer edges. Profile wallets whose gross incoming equals gross outgoing, then cross-reference signer, transfer authority, ATA and program/PDA counterparty evidence. This is a candidate-discovery profile, not automatic attribution.",
 source:{unresolvedFile:UNRESOLVED,candidateFile:CANDIDATES,baseFile:BASE,batchFiles},
 summary:{...counts,classificationCounts,directionLabelCounts,labelCounts,actorEvidenceCounts},
 examples:examples.slice(0,250)};
fs.writeFileSync(OUTPUT,JSON.stringify(report));
console.log("Stage 46 routed-through profile:",JSON.stringify(report.summary));
console.log("Wrote",OUTPUT);
if(counts.missingParsed||counts.missingCandidate||counts.parsed!==counts.expected||counts.candidates!==counts.expected)
 console.log("Coverage is incomplete; do not generalize the profile.");
