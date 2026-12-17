import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const INPUT="trade-attribution-stage54-corrected-wallet-candidate-evaluation.json";
const OUTPUT="trade-attribution-stage67-multiple-owner-delta-review.json";
const report=JSON.parse(fs.readFileSync(INPUT,"utf8"));
if(report.mint!==MINT||report.transactions?.length!==12832)throw new Error("Invalid Stage 54 input");
const rows=report.transactions.filter(x=>x.classification==="ambiguous-multiple-nonzero-oncurve-owners");
if(rows.length!==36)throw new Error("Expected 36 multiple-nonzero-owner transactions");
const patterns=new Map(),walletCounts=new Map(),walletDeltas=new Map(),examples=[];
let maxOwners=0,signerOwnerMatches=0,ataOwnerMatches=0,allOwnersBuy=0,allOwnersSell=0,mixedDirections=0;
for(const tx of rows){
 const participants=(tx.participantEvidence||[]).filter(e=>BigInt(e.deltaRaw||"0")!==0n);
 if(participants.length<2)throw new Error("Multiple-owner class has fewer than two nonzero owners");
 maxOwners=Math.max(maxOwners,participants.length);
 const dirs=[...new Set(participants.map(e=>e.direction))].sort().join("+");
 patterns.set(dirs,(patterns.get(dirs)||0)+1);
 if(participants.every(e=>e.direction==="buy"))allOwnersBuy++;
 else if(participants.every(e=>e.direction==="sell"))allOwnersSell++;
 else mixedDirections++;
 if(participants.some(e=>e.signer))signerOwnerMatches++;
 if(participants.some(e=>e.ataWallet))ataOwnerMatches++;
 for(const e of participants){walletCounts.set(e.wallet,(walletCounts.get(e.wallet)||0)+1);walletDeltas.set(e.wallet,(walletDeltas.get(e.wallet)||0n)+BigInt(e.deltaRaw));}
 if(examples.length<36)examples.push({signature:tx.signature,signers:tx.signers,participants:participants.map(e=>({wallet:e.wallet,deltaRaw:e.deltaRaw,direction:e.direction,ataWallet:e.ataWallet,signer:e.signer,sourceOwner:e.sourceOwner,destinationOwner:e.destinationOwner})),transfers:tx.punchTransfers||[]});
}
const output={version:1,mint:MINT,createdAt:new Date().toISOString(),scope:"Full review of all 36 transactions with multiple nonzero on-curve PUNCH owner deltas. Preserves every affected wallet and its own delta; does not arbitrarily select one wallet or collapse multiple recipients into a single trader. No production writes.",source:{candidateReport:INPUT},summary:{targetTransactions:rows.length,directionPatterns:Object.fromEntries(patterns),transactionsWhereAllNonzeroOwnersAreBuyers:allOwnersBuy,transactionsWhereAllNonzeroOwnersAreSellers:allOwnersSell,transactionsWithMixedDirections:mixedDirections,maxNonzeroOwnersInTransaction:maxOwners,transactionsWithSignerMatchingNonzeroOwner:signerOwnerMatches,transactionsWithATAEvidenceForNonzeroOwner:ataOwnerMatches,uniqueNonzeroOwnerWallets:walletCounts.size,mostFrequentOwners:[...walletCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,30),conclusion:"Multiple nonzero on-curve PUNCH owners in one transaction are separate balance-changing participants. Retain each wallet and its individual delta; do not choose one arbitrarily or assume the fee payer/signer is the trader."},examples};
fs.writeFileSync(OUTPUT,JSON.stringify(output,null,2));
console.log(JSON.stringify({summary:output.summary,examples:examples.slice(0,5)},null,2));
if(rows.length!==36||mixedDirections!==0||allOwnersBuy+allOwnersSell!==36)throw new Error("Unexpected multi-owner direction pattern; manual review required");
