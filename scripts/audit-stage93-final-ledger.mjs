import fs from "node:fs";
const prior=JSON.parse(fs.readFileSync("input/stage90/trade-attribution-stage90-reconciled-ledger.json","utf8"));
const audit=JSON.parse(fs.readFileSync("input/stage92/trade-attribution-stage92-residual-destination-trace.json","utf8"));
if(prior.mint!=="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump"||prior.summary.confirmedUniqueTransactions!==823)throw Error("Stage 90 ledger invalid");
if(audit.summary.residualCandidates!==8||audit.summary.audited!==8||audit.summary.errors!==0||audit.summary.confirmedByAllRouteChecks!==8)throw Error("Stage 92 did not validate all eight residual candidates");
const seen=new Set(prior.trades.map(x=>x.signature));
const additions=[];
for(const t of audit.transactions){
 if(!t.confirmedByAllRouteChecks||!t.success||!t.exactWalletAtaDelta||!t.matchingPunchTransfers?.length||!t.dexInstructionMatches?.length)throw Error("Stage 92 validation failure "+t.signature);
 if(seen.has(t.signature))throw Error("Duplicate residual signature "+t.signature);
 seen.add(t.signature);
 additions.push({signature:t.signature,wallet:t.wallet,direction:t.direction,candidatePunchAmountRaw:t.expectedAmountRaw,punchDeltaRaw:t.expectedAmountRaw,exactPunchAmount:true,sourceStage:92,router:[...new Set(t.dexInstructionMatches.map(x=>x.programId))].join(","),destinationTokenAccount:t.recipientAta,transferAuthority:t.matchingPunchTransfers[0].authority,transferSource:t.matchingPunchTransfers[0].source,routeValidation:"exact_wallet_ata_delta+exact_incoming_transfer+explicit_dex_destination"});
}
const trades=[...prior.trades,...additions].sort((a,b)=>a.signature.localeCompare(b.signature));
const raw=t=>BigInt(t.candidatePunchAmountRaw||t.expectedAmountRaw||t.destinationAccountDeltaRaw||t.destinationDeltaRaw||"0");
const buys=trades.filter(t=>t.direction==="buy"),sells=trades.filter(t=>t.direction==="sell");
const sum=xs=>xs.reduce((n,t)=>n+raw(t),0n);
const summary={...prior.summary,confirmedUniqueTransactions:trades.length,coveragePercent:Number((trades.length/12832*100).toFixed(2)),buys:buys.length,sells:sells.length,buyTokens:Number(sum(buys))/1e6,sellTokens:Number(sum(sells))/1e6,netTokens:Number(sum(buys)-sum(sells))/1e6,uniqueWallets:new Set(trades.map(t=>t.wallet)).size,sourceCounts:{...prior.summary.sourceCounts,"92":additions.length},stage92ResidualCandidates:audit.summary.residualCandidates,stage92Validated:audit.summary.confirmedByAllRouteChecks,productionChanges:0};
if(summary.confirmedUniqueTransactions!==831||summary.buys!==821||summary.sells!==10||summary.uniqueWallets!==414)throw Error("Unexpected Stage 93 totals "+JSON.stringify(summary));
const output={...prior,version:2,generatedAt:new Date().toISOString(),scope:"Investigation-only reconciled verified trade ledger. No production holder, tier, reward, or website data changed.",method:prior.method+" Stage 92 adds eight residual high-confidence buys after exact candidate-owned PUNCH ATA delta, exact incoming transferChecked amount, and explicit DEX instruction destination/mint verification.",summary,trades};
fs.writeFileSync("trade-attribution-stage93-final-verified-ledger.json",JSON.stringify(output,null,2));
fs.writeFileSync("trade-attribution-stage93-summary.json",JSON.stringify({summary,stage92Additions:additions},null,2));
console.log("Stage 93 final ledger",JSON.stringify(summary,null,2));
