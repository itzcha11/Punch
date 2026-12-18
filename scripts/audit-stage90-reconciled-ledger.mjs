import fs from "node:fs";
import path from "node:path";

const read = p => JSON.parse(fs.readFileSync(p, "utf8"));
const files = {
  s78: "input/stage78/trade-attribution-stage78-validated-trade-ledger.json",
  s82: "input/stage82/trade-attribution-stage82-router-destination-audit.json",
  s83: "input/stage83/trade-attribution-stage83-router-destination-audit.json",
  s86: "input/stage86/trade-attribution-stage86-dflow-destination-verification.json",
  s87: "input/stage87/trade-attribution-stage87-dflow-retry.json",
  s89: "input/stage89/trade-attribution-stage89-token-flow-trace.json"
};
for (const [k,p] of Object.entries(files)) if (!fs.existsSync(p)) throw new Error("Missing input "+k+": "+p);
const data = Object.fromEntries(Object.entries(files).map(([k,p])=>[k,read(p)]));
const PUNCH="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const stage89Program={Bitget:"s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC",Other:null};
const otherPrograms=new Set(["58PMEdUAwvLytNNwCbzrYyhLoh3jpsNV4fW9dT9ibuRc","BN111AnCthcdPVNJ6jkir9TDaS7xqXT8EhetAmYpNqFt","AveaiuA1emN71q9mS2QQ9BEWNAAHmp8sHSvwLFHQjufM","T1TANpTeScyeqVzzgNViGDNrkQ6qHz9KrSBS4aNXvGT"]);
function validate89(t){
 if(!t.success || t.error) return {ok:false,reason:"transaction_failed_or_error"};
 const wallet=t.wallet, expected=BigInt(t.expectedPunchDeltaRaw||"0");
 if(expected<=0n || expected!==BigInt(t.candidatePunchAmountRaw||"0")) return {ok:false,reason:"candidate_amount_mismatch"};
 const pre=new Map(),post=new Map();
 for(const b of t.punchBalances||[]){
  if(b.mint!==PUNCH||b.owner!==wallet) continue;
  const amount=BigInt(b.uiTokenAmount?.amount||"0");
  (b.side==="pre"?pre:post).set(b.account,amount);
 }
 const deltas=new Map();
 for(const a of new Set([...pre.keys(),...post.keys()])) deltas.set(a,(post.get(a)||0n)-(pre.get(a)||0n));
 const exactAta=[...deltas].filter(([a,v])=>v===expected&&v>0n).map(([a])=>a);
 if(!exactAta.length) return {ok:false,reason:"no_exact_wallet_ata_delta"};
 const transfer=(t.tokenTransfers||[]).find(tr=>tr.type==="transferChecked"&&tr.info?.mint===PUNCH&&exactAta.includes(tr.info.destination)&&BigInt(tr.info.tokenAmount?.amount||"0")===expected);
 if(!transfer) return {ok:false,reason:"no_exact_incoming_punch_transfer"};
 const top=(t.instructions||[]).filter(ix=>!ix.inner).map(ix=>ix.programId);
 const programOk=t.source==="Bitget"?top.includes(stage89Program.Bitget):top.some(p=>otherPrograms.has(p));
 if(!programOk) return {ok:false,reason:"source_dex_program_not_top_level"};
 return {ok:true,ata:transfer.info.destination,sourceAuthority:transfer.info.authority,sourceTokenAccount:transfer.info.source,amountRaw:expected.toString()};
}
const rows=[];
for(const t of data.s78.trades) rows.push({...t,sourceStage:78,direction:t.expectedDirection,router:"FLaSHx"});
for(const t of data.s82.trades) rows.push({...t,sourceStage:82,direction:"buy"});
for(const t of data.s83.trades) rows.push({...t,sourceStage:83,direction:"buy"});
for(const t of data.s86.transactions) if(t.confirmedByAllConditions) rows.push({...t,sourceStage:86,direction:"buy"});
if(data.s87.result?.confirmed) rows.push({...data.s87.result,sourceStage:87,direction:"buy",router:"DFlow"});
const stage89Validation=data.s89.transactions.map(t=>({t,v:validate89(t)}));
for(const {t,v} of stage89Validation) if(v.ok) rows.push({...t,sourceStage:89,direction:"buy",routeValidation:v});
const priority={78:0,82:1,83:2,86:3,87:4,89:5};
const bySignature=new Map();
for(const row of rows){
 const old=bySignature.get(row.signature);
 if(!old||priority[row.sourceStage]<priority[old.sourceStage]) bySignature.set(row.signature,row);
}
const trades=[...bySignature.values()].sort((a,b)=>(a.signature||"").localeCompare(b.signature||""));
const duplicates=rows.length-trades.length;
const amount=t=>BigInt(t.candidatePunchAmountRaw||t.expectedAmountRaw||t.destinationAccountDeltaRaw||t.destinationDeltaRaw||"0");
const buys=trades.filter(t=>t.direction==="buy"),sells=trades.filter(t=>t.direction==="sell");
const sum=a=>a.reduce((n,t)=>n+amount(t),0n);
const sourceCounts=Object.fromEntries([78,82,83,86,87,89].map(s=>[String(s),trades.filter(t=>t.sourceStage===s).length]));
const wallets=new Set(trades.map(t=>t.wallet).filter(Boolean));
const summary={
 originalTransactionSet:12832,
 confirmedUniqueTransactions:trades.length,
 coveragePercent:Number((trades.length/12832*100).toFixed(2)),
 buys:buys.length,sells:sells.length,
 buyTokens:Number(sum(buys))/1e6,
 sellTokens:Number(sum(sells))/1e6,
 netTokens:Number(sum(buys)-sum(sells))/1e6,
 uniqueWallets:wallets.size,
 sourceCounts,
 stage89Candidates:data.s89.summary.candidates,
 stage89Audited:data.s89.summary.audited,
 stage89Validated:stage89Validation.filter(x=>x.v.ok).length,
 stage89Rejected:stage89Validation.filter(x=>!x.v.ok).length,
 stage89OverlapsWithEarlierStages:stage89Validation.filter(x=>x.v.ok&&[...bySignature.values()].some(y=>y.signature===x.t.signature&&y.sourceStage!==89)).length,
 duplicateRowsRemoved:duplicates,
 productionChanges:0
};
if(data.s78.summary.confirmedTransactions!==22||data.s82.summary.highConfidenceAdditionalTrades!==314||data.s83.summary.additionalConfirmedTrades!==60||data.s86.summary.confirmedByAllConditions!==441||!data.s87.result.confirmed) throw new Error("Prior-stage source validation failed");
if(data.s89.summary.audited!==33||data.s89.summary.errors!==0||summary.stage89Validated!==33) throw new Error("Stage 89 strict validation did not pass all 33");
if(summary.confirmedUniqueTransactions!==823||summary.stage89OverlapsWithEarlierStages!==4) throw new Error("Unexpected deduplication total; stop before publishing");
if(summary.productionChanges!==0) throw new Error("Production mutation detected");
const ledger={version:1,mint:PUNCH,scope:"Investigation-only reconciled ledger. No production holder, tier, reward, or website data changed.",method:"Deduplicate the independently validated Stage 78, 82, 83, 86, 87 and 89 results by transaction signature. Stage 89 requires successful transaction, source DEX top-level instruction, exact candidate amount, exact positive wallet-owned PUNCH token-account delta, and a parsed incoming transferChecked PUNCH transfer of the same amount to that account.",summary,trades};
fs.writeFileSync("trade-attribution-stage90-reconciled-ledger.json",JSON.stringify(ledger,null,2));
fs.writeFileSync("trade-attribution-stage90-summary.json",JSON.stringify({summary,stage89Validation:stage89Validation.map(({t,v})=>({signature:t.signature,wallet:t.wallet,source:t.source,...v}))},null,2));
console.log("Stage 90 reconciled ledger",JSON.stringify(summary,null,2));
