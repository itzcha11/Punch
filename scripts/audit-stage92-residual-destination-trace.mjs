import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const data=JSON.parse(fs.readFileSync("trade-attribution-row-level-dataset.json","utf8"));
const s69=JSON.parse(fs.readFileSync("trade-attribution-stage69-program-scoped-swap-audit.json","utf8"));
const ledger=JSON.parse(fs.readFileSync("input/stage90/trade-attribution-stage90-reconciled-ledger.json","utf8"));
const blix=JSON.parse(fs.readFileSync("input/stage91/trade-attribution-stage91-residual-blix-audit.json","utf8"));
if(data.rows?.length!==12832||s69.rows?.length!==1122||ledger.summary?.confirmedUniqueTransactions!==823||blix.summary?.residualCandidates!==8)throw Error("Input validation failed");
const confirmed=new Set(ledger.trades.map(x=>x.signature));
const candidates=data.rows.filter(x=>x.attributionStatus==="high-confidence-buyer-or-seller-candidate"&&!confirmed.has(x.signature));
const s69Map=new Map(s69.rows.map(x=>[x.signature,x]));
const blixMap=new Map(blix.transactions.map(x=>[x.signature,x]));
const rpc="https://mainnet.helius-rpc.com/?api-key="+KEY,sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){let last;for(let a=0;a<8;a++){try{const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No result");return j.result}catch(e){last=e;if(a<7)await sleep(Math.min(1000*2**a,20000))}}throw last}
const keyOf=x=>typeof x==="string"?x:x?.pubkey||null;
const results=[];
for(let i=0;i<candidates.length;i++){
 const c=candidates[i],p=c.directionCandidate==="buy"?c.buyerParticipants?.[0]:c.sellerParticipants?.[0],e=s69Map.get(c.signature);
 const wallet=p?.wallet,expected=BigInt(p?.amountRaw||"0");
 try{
  const tx=await getTx(c.signature),meta=tx.meta||{},msg=tx.transaction?.message||{},keys=msg.accountKeys||[];
  const pre=new Map(),post=new Map();
  for(const b of meta.preTokenBalances||[])if(b.mint===MINT&&b.owner===wallet)pre.set(keyOf(keys[b.accountIndex]),BigInt(b.uiTokenAmount?.amount||"0"));
  for(const b of meta.postTokenBalances||[])if(b.mint===MINT&&b.owner===wallet)post.set(keyOf(keys[b.accountIndex]),BigInt(b.uiTokenAmount?.amount||"0"));
  const deltas=new Map();
  for(const ata of new Set([...pre.keys(),...post.keys()]))deltas.set(ata,(post.get(ata)||0n)-(pre.get(ata)||0n));
  const exactAtas=[...deltas].filter(([ata,d])=>d===expected&&d>0n).map(([ata])=>ata);
  const transfers=[];
  const all=[...(msg.instructions||[]).map((ix,index)=>({...ix,topIndex:index,inner:false})),...(meta.innerInstructions||[]).flatMap(g=>g.instructions.map(ix=>({...ix,topIndex:g.index,inner:true})))];
  for(const ix of all){const parsed=ix.parsed;if(!parsed?.info)continue;const info=parsed.info;if(parsed.type==="transferChecked"&&info.mint===MINT&&exactAtas.includes(info.destination)&&BigInt(info.tokenAmount?.amount||"0")===expected)transfers.push({authority:info.authority||null,source:info.source,destination:info.destination,amountRaw:info.tokenAmount.amount,topIndex:ix.topIndex,inner:ix.inner});}
  const expectedDex=new Set([...(e?.pumpSwapInstructions||[]),...(e?.pumpFunInstructions||[]),...(e?.otherProgramSwapLabels||[])].map(x=>x.programId).filter(Boolean));
  const dexMatches=[];
  for(const ix of msg.instructions||[]){
   const program=ix.programId||null,accounts=(ix.accounts||[]).map(a=>typeof a==="number"?keyOf(keys[a]):keyOf(a)||String(a));
   if(expectedDex.has(program)&&exactAtas.some(ata=>accounts.includes(ata))&&accounts.includes(MINT))dexMatches.push({programId:program,accounts:accounts.length,recipientAtaIndexes:accounts.flatMap((a,n)=>exactAtas.includes(a)?[n]:[]),punchMintIndexes:accounts.flatMap((a,n)=>a===MINT?[n]:[])});
  }
  const exactAta=exactAtas[0]||null,deltaMatch=!!exactAta,transferMatch=transfers.length>0,dexRouteMatch=dexMatches.length>0,success=!meta.err;
  const ok=success&&deltaMatch&&transferMatch&&dexRouteMatch&&expected>0n;
  results.push({signature:c.signature,wallet,direction:c.directionCandidate,expectedAmountRaw:expected.toString(),success,exactWalletAtaDelta:deltaMatch,recipientAta:exactAta,matchingPunchTransfers:transfers,dexInstructionMatches:dexMatches,blixType:blixMap.get(c.signature)?.blixType||null,blixPunchSide:blixMap.get(c.signature)?.blixPunchSide||null,blixAmountMatch:blixMap.get(c.signature)?.amountMatch||false,confirmedByAllRouteChecks:ok});
 }catch(err){results.push({signature:c.signature,wallet,error:String(err.message||err),confirmedByAllRouteChecks:false})}
 console.log("Stage 92 progress "+(i+1)+"/"+candidates.length);
}
const passed=results.filter(x=>x.confirmedByAllRouteChecks);
const summary={residualCandidates:candidates.length,audited:results.length,errors:results.filter(x=>x.error).length,exactWalletAtaDelta:results.filter(x=>x.exactWalletAtaDelta).length,exactIncomingPunchTransfer:results.filter(x=>x.matchingPunchTransfers?.length).length,explicitDexDestinationMatch:results.filter(x=>x.dexInstructionMatches?.length).length,confirmedByAllRouteChecks:passed.length,productionChanges:0};
fs.writeFileSync("trade-attribution-stage92-residual-destination-trace.json",JSON.stringify({version:1,mint:MINT,scope:"Investigation only; no production data changed.",method:"For each of the eight remaining high-confidence candidates, independently verify successful transaction, exact positive PUNCH balance delta in a candidate-owned token account, exact incoming transferChecked amount to that ATA, and the ATA plus PUNCH mint appearing in a top-level DEX instruction identified by Stage 69.",summary,transactions:results},null,2));
console.log("Stage 92 summary",JSON.stringify(summary,null,2));
