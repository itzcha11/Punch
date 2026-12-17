import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT = "trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT = "trade-attribution-stage64-routed-through-transfer-graph.json";
const report = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (report.mint !== MINT || report.transactions?.length !== 12832) throw new Error("Invalid Stage 54 input");
const rows = report.transactions.filter(x => x.classification === "single-owner-routed-through-no-net-delta");
if (rows.length !== 6350) throw new Error("Expected 6,350 routed-through transactions");

const ownerClasses = new Map();
const flowShapes = {};
const programCounts = new Map();
const walletCounts = new Map();
const examples = [];
let signerMatch=0, authorityMatch=0, sourceAndDestination=0, equalAmounts=0, noEdges=0, nonzeroDelta=0, otherOnCurveOwnerTx=0;
let totalEdges=0;
for (const tx of rows) {
  const wallet = tx.ownerCandidates?.[0];
  if (!wallet) throw new Error("Missing routed-through owner candidate: "+tx.signature);
  walletCounts.set(wallet,(walletCounts.get(wallet)||0)+1);
  const evidence = (tx.participantEvidence||[]).find(x=>x.wallet===wallet);
  if (evidence?.signer) signerMatch++;
  if (evidence?.transferAuthority) authorityMatch++;
  if (BigInt(evidence?.deltaRaw||"0")!==0n) nonzeroDelta++;
  const edges = tx.punchTransfers || [];
  totalEdges += edges.length;
  if (!edges.length) noEdges++;
  const incoming = edges.filter(e=>e.destinationOwner===wallet);
  const outgoing = edges.filter(e=>e.sourceOwner===wallet);
  if (incoming.length && outgoing.length) sourceAndDestination++;
  const inAmount=incoming.reduce((n,e)=>n+BigInt(e.amountRaw||"0"),0n);
  const outAmount=outgoing.reduce((n,e)=>n+BigInt(e.amountRaw||"0"),0n);
  if (inAmount===outAmount && inAmount>0n) equalAmounts++;
  const pmap=new Map((tx.programOrPdaCounterparties||[]).map(p=>[p.address,p]));
  const otherOwners=(tx.changedOwners||[]).filter(x=>x!==wallet);
  let hasOtherOnCurve=false;
  for(const address of otherOwners){
    const p=pmap.get(address)||{};
    const kind=p.ownerProgram?"program-owned":
      p.accountClass==="off-curve-pda-not-present"||p.accountClass==="system-owned-off-curve-pda"?"off-curve-pda":"unclassified";
    ownerClasses.set(kind,(ownerClasses.get(kind)||0)+1);
    const label=p.programName||p.ownerProgram||p.accountClass||"unknown";
    programCounts.set(label,(programCounts.get(label)||0)+1);
    if(kind==="unclassified")hasOtherOnCurve=true;
  }
  if(hasOtherOnCurve)otherOnCurveOwnerTx++;
  const shape = [
    incoming.length ? "candidate-receives" : "no-candidate-in",
    outgoing.length ? "candidate-sends" : "no-candidate-out",
    inAmount===outAmount && inAmount>0n ? "balanced" : "unbalanced"
  ].join("|");
  flowShapes[shape]=(flowShapes[shape]||0)+1;
  if(examples.length<25) examples.push({
    signature:tx.signature,wallet,signers:tx.signers,evidence,
    instructionDirectionLabel:tx.directionLabel||tx.direction||"unknown",
    incomingEdges:incoming,outgoingEdges:outgoing,
    otherChangedOwners:otherOwners.map(address=>({address,classification:pmap.get(address)||null}))
  });
}
const output={
 version:1,mint:MINT,createdAt:new Date().toISOString(),
 scope:"Full 6,350 single-owner-routed-through/no-net-delta cohort. Reconstructs PUNCH transfer edges around the candidate wallet and distinguishes net buyer/seller activity from zero-net intermediary routing. No production writes and no automatic attribution.",
 source:{candidateReport:INPUT},
 summary:{
  targetTransactions:rows.length,uniqueCandidateWallets:walletCounts.size,
  candidateIsSignerTransactions:signerMatch,candidateIsTransferAuthorityTransactions:authorityMatch,
  candidateHasBothIncomingAndOutgoingPUNCH:sourceAndDestination,
  candidateIncomingEqualsOutgoingAmount:equalAmounts,
  transactionsWithNoPUNCHTransferEdges:noEdges,transactionsWithNonzeroCandidateDelta:nonzeroDelta,
  transactionsWithOtherUnclassifiedOwner:otherOnCurveOwnerTx,
  totalPUNCHTransferEdges:totalEdges,
  transferFlowShapes:flowShapes,
  nonCandidateChangedOwnerClasses:Object.fromEntries(ownerClasses),
  nonCandidateChangedOwnerPrograms:Object.fromEntries([...programCounts.entries()].sort((a,b)=>b[1]-a[1])),
  topCandidateWallets:[...walletCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,30),
  conclusion:"A zero-net wallet that receives and sends equal PUNCH within one transaction is a routed-through participant, not a net PUNCH buyer or seller for that transaction. Instruction labels alone must not turn this into a buy or sell."
 },
 examples
};
fs.writeFileSync(OUTPUT,JSON.stringify(output,null,2));
console.log(JSON.stringify({summary:output.summary,examples:examples.slice(0,5)},null,2));
if(signerMatch!==6350||authorityMatch!==6350||nonzeroDelta!==0||otherOnCurveOwnerTx!==0)throw new Error("Unexpected routed-through evidence; inspect before drawing conclusions");
