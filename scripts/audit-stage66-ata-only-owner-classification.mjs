import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT="trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT="trade-attribution-stage66-ata-only-owner-classification.json";
const report=JSON.parse(fs.readFileSync(INPUT,"utf8"));
if(report.mint!==MINT||report.transactions?.length!==12832)throw new Error("Invalid Stage 54 input");
const rows=report.transactions.filter(x=>x.classification==="no-oncurve-owner-punch-ata-only");
if(rows.length!==217)throw new Error("Expected 217 PUNCH ATA-only/no-owner transactions");
const ownerClasses=new Map(), programs=new Map(), signerRoles=new Map(), txClasses=new Map();
const examples=[];let signerChangedOwner=0,authorityChangedOwner=0,missingAta=0,noChanged=0,unclassified=0,totalEdges=0,ataSignerOverlap=0,anyOwner=0;
for(const tx of rows){
 const changed=tx.changedOwners||[],signers=tx.signers||[],authorities=tx.transferAuthorities||[],atas=tx.ataWallets||[];
 const meta=new Map((tx.programOrPdaCounterparties||[]).map(x=>[x.address,x]));
 if(!atas.length)missingAta++;
 if(!changed.length)noChanged++;
 if((tx.ownerCandidates||[]).length)anyOwner++;
 if(changed.some(x=>signers.includes(x)))signerChangedOwner++;
 if(changed.some(x=>authorities.includes(x)))authorityChangedOwner++;
 if(signers.some(x=>atas.includes(x)))ataSignerOverlap++;
 totalEdges+=(tx.punchTransfers||[]).length;
 const owners=changed.map(address=>{
  const p=meta.get(address)||{};
  const kind=p.ownerProgram?"program-owned":p.accountClass==="off-curve-pda-not-present"||p.accountClass==="system-owned-off-curve-pda"?"off-curve-pda":"unclassified";
  if(kind==="unclassified")unclassified++;
  ownerClasses.set(kind,(ownerClasses.get(kind)||0)+1);
  const label=p.programName||p.ownerProgram||p.accountClass||"unknown";
  programs.set(label,(programs.get(label)||0)+1);
  return {address,kind,ownerProgram:p.ownerProgram||null,programName:p.programName||null,accountClass:p.accountClass||null};
 });
 const signersInfo=signers.map(s=>{
  const e=(tx.participantEvidence||[]).find(x=>x.wallet===s)||{};
  const role=e.ataWallet?"signer-and-ata":e.transferAuthority?"signer-and-authority":"signer-only";
  signerRoles.set(role,(signerRoles.get(role)||0)+1);
  return {wallet:s,ataWallet:!!e.ataWallet,transferAuthority:!!e.transferAuthority,sourceOwner:!!e.sourceOwner,destinationOwner:!!e.destinationOwner};
 });
 const cls=owners.every(x=>x.kind==="program-owned")?"program-owned-only":owners.every(x=>x.kind==="off-curve-pda")?"off-curve-pda-only":owners.some(x=>x.kind==="unclassified")?"contains-unclassified-owner":"mixed-program-and-pda";
 txClasses.set(cls,(txClasses.get(cls)||0)+1);
 if(examples.length<30)examples.push({signature:tx.signature,signers:signersInfo,ataWallets:atas,changedOwners:owners,transferAuthorities:authorities,punchTransfers:tx.punchTransfers||[]});
}
const output={version:1,mint:MINT,createdAt:new Date().toISOString(),scope:"Full-cohort structural classification of all 217 PUNCH ATA-only/no-on-curve-owner transactions. Tests signer/ATA overlap and whether changed PUNCH owners resolve to program-owned accounts or off-curve PDAs. ATA association is not treated as proof of trader ownership. No production writes and no automatic attribution.",source:{candidateReport:INPUT},summary:{targetTransactions:rows.length,transactionsByChangedOwnerClass:Object.fromEntries(txClasses),changedOwnerOccurrencesByClass:Object.fromEntries(ownerClasses),changedOwnerOccurrencesByProgram:[...programs.entries()].sort((a,b)=>b[1]-a[1]),signerRoleOccurrences:Object.fromEntries(signerRoles),transactionsWithSignerAsChangedOwner:signerChangedOwner,transactionsWithChangedOwnerAsTransferAuthority:authorityChangedOwner,transactionsWithAnyOnCurveOwnerCandidate:anyOwner,transactionsWithSignerMatchingATA:ataSignerOverlap,transactionsWithNoATAEvidence:missingAta,transactionsWithNoChangedOwners:noChanged,unclassifiedChangedOwnerOccurrences:unclassified,totalPUNCHTransferEdges:totalEdges,conclusion:"An ATA association or signer match does not independently establish the human owner of the changed PUNCH token accounts. Without a resolved on-curve owner and balance delta, these transactions remain unattributed."},examples};
fs.writeFileSync(OUTPUT,JSON.stringify(output,null,2));
console.log(JSON.stringify({summary:output.summary,examples:examples.slice(0,5)},null,2));
if(rows.length!==217||anyOwner!==0||unclassified!==0||missingAta!==0)throw new Error("Unexpected ATA-only owner evidence; inspect before proceeding");
