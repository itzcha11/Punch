import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const audit=JSON.parse(fs.readFileSync("input/stage94/trade-attribution-stage94-routed-flow-audit.json","utf8"));
const prior=JSON.parse(fs.readFileSync("input/stage93/trade-attribution-stage93-final-verified-ledger.json","utf8"));
const previous=JSON.parse(fs.readFileSync("input/stage95/trade-attribution-stage95-fresh-rpc-validation.json","utf8"));
const retrySigs=new Set(previous.transactions.filter(x=>x.error).map(x=>x.signature));
if(audit.mint!==MINT||audit.summary.targetTransactions!==6350||audit.summary.withFullIncomingAndOutgoingCoverage!==6327||prior.mint!==MINT||prior.summary.confirmedUniqueTransactions!==831)throw Error("Stage 95 input validation failed");
const priorSigs=new Set(prior.trades.map(x=>x.signature));
const candidates=audit.transactions.filter(t=>t.routedWallets?.length===1&&t.routedWallets[0].fullFlowCoverage&&t.routedWallets[0].matchedLegs?.length);
if(candidates.length!==6327)throw Error("Expected 6,327 full-flow routed candidates; found "+candidates.length);
const retryCandidates=candidates.filter(t=>retrySigs.has(t.signature));
if(retryCandidates.length!==retrySigs.size||retryCandidates.length!==previous.summary.errors)throw Error("Retry signature set does not match Stage 95 error records");
candidates.splice(0,candidates.length,...retryCandidates);
console.log("Retrying only "+candidates.length+" Stage 95 HTTP failures");
if(candidates.some(t=>priorSigs.has(t.signature)))throw Error("Stage 94 candidate overlaps prior verified ledger");
const rpc="https://mainnet.helius-rpc.com/?api-key="+KEY;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){let last;for(let a=0;a<9;a++){try{const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No result");return j.result}catch(e){last=e;if(a<8)await sleep(Math.min(1000*2**a,20000))}}throw last}
const keyOf=x=>typeof x==="string"?x:x?.pubkey||null;
const results=new Array(candidates.length);let next=0,done=0;
async function worker(){while(true){const i=next++;if(i>=candidates.length)return;const t=candidates[i],w=t.routedWallets[0],wallet=w.wallet;try{
 const tx=await getTx(t.signature),meta=tx.meta||{},msg=tx.transaction?.message||{},keys=msg.accountKeys||[];
 const ixList=[];
 for(let n=0;n<(msg.instructions||[]).length;n++){const ix=msg.instructions[n];ixList.push({programId:ix.programId||null,accounts:(ix.accounts||[]).map(a=>typeof a==="number"?keyOf(keys[a]):keyOf(a)||String(a)),inner:false,index:n,parsed:ix.parsed||null})}
 for(const g of meta.innerInstructions||[])for(let n=0;n<(g.instructions||[]).length;n++){const ix=g.instructions[n];ixList.push({programId:ix.programId||null,accounts:(ix.accounts||[]).map(a=>typeof a==="number"?keyOf(keys[a]):keyOf(a)||String(a)),inner:true,index:g.index,parsed:ix.parsed||null})}
 const transfers=ixList.filter(ix=>["transferChecked","transfer"].includes(ix.parsed?.type)&&ix.parsed?.info?.mint===MINT).map(ix=>({source:ix.parsed.info.source,destination:ix.parsed.info.destination,authority:ix.parsed.info.authority||null,amountRaw:String(ix.parsed.info.tokenAmount?.amount??ix.parsed.info.amount??""),inner:ix.inner,index:ix.index}));
 const keyIndex=keys.findIndex(k=>keyOf(k)===wallet),walletKey=keyIndex>=0?keys[keyIndex]:null;
 const signer=walletKey&&typeof walletKey==="object"&&typeof walletKey.signer==="boolean"?walletKey.signer:(keyIndex>=0&&keyIndex<(msg.header?.numRequiredSignatures||0));
 const legResults=w.matchedLegs.map(leg=>{
  const transfer=transfers.find(x=>x.source===leg.sourceTokenAccount&&x.destination===leg.destinationTokenAccount&&x.amountRaw===leg.amountRaw);
  const matches=(leg.dexMatches||[]).map(m=>ixList.find(ix=>ix.programId===m.programId&&ix.accounts.includes(leg.sourceTokenAccount)&&ix.accounts.includes(leg.destinationTokenAccount)&&ix.accounts.includes(MINT)&&(ix.accounts.includes(wallet)||leg.authority===wallet))).filter(Boolean);
  return {direction:leg.direction,amountRaw:leg.amountRaw,transferMatch:!!transfer,dexInstructionMatch:matches.length>0,authorityMatch:transfer?.authority===wallet,programIds:[...new Set(matches.map(x=>x.programId))]};
 });
 const allLegsVerified=legResults.length>0&&legResults.every(x=>x.transferMatch&&x.dexInstructionMatch);
 const walletTransferAuthority=legResults.some(x=>x.authorityMatch);
 const buyRaw=legResults.filter(x=>x.direction==="buy"&&x.transferMatch&&x.dexInstructionMatch).reduce((n,x)=>n+BigInt(x.amountRaw),0n);
 const sellRaw=legResults.filter(x=>x.direction==="sell"&&x.transferMatch&&x.dexInstructionMatch).reduce((n,x)=>n+BigInt(x.amountRaw),0n);
 const success=!meta.err,confirmed=success&&signer&&allLegsVerified&&walletTransferAuthority&&buyRaw===BigInt(w.expectedIncomingRaw)&&sellRaw===BigInt(w.expectedOutgoingRaw);
 results[i]={signature:t.signature,wallet,success,signer,walletTransferAuthority,expectedIncomingRaw:w.expectedIncomingRaw,expectedOutgoingRaw:w.expectedOutgoingRaw,buyAmountRaw:buyRaw.toString(),sellAmountRaw:sellRaw.toString(),expectedLegs:legResults.length,verifiedLegs:legResults.filter(x=>x.transferMatch&&x.dexInstructionMatch).length,allLegsVerified,confirmedByFreshHeliusRpc:confirmed,programIds:[...new Set(legResults.flatMap(x=>x.programIds))],error:null};
 }catch(e){results[i]={signature:t.signature,wallet,error:String(e.message||e),confirmedByFreshHeliusRpc:false}}done++;if(done%100===0||done===candidates.length)console.log("Fresh Helius validation "+done+"/"+candidates.length)}}
await Promise.all(Array.from({length:1},worker));
const confirmed=results.filter(x=>x.confirmedByFreshHeliusRpc);
const sum=(arr,k)=>arr.reduce((n,x)=>n+BigInt(x[k]||"0"),0n);
const summary={candidates:candidates.length,audited:results.length,errors:results.filter(x=>x.error).length,successfulTransactions:results.filter(x=>x.success).length,signerMatches:results.filter(x=>x.signer).length,walletTransferAuthorityMatches:results.filter(x=>x.walletTransferAuthority).length,allLegsVerified:results.filter(x=>x.allLegsVerified).length,confirmedRoundTripTransactions:confirmed.length,verifiedBuyLegs:confirmed.reduce((n,x)=>n+x.expectedLegs,0),buyTokens:Number(sum(confirmed,"buyAmountRaw"))/1e6,sellTokens:Number(sum(confirmed,"sellAmountRaw"))/1e6,uniqueWallets:new Set(confirmed.map(x=>x.wallet)).size,productionChanges:0};
fs.writeFileSync("trade-attribution-stage95-fresh-rpc-validation.json",JSON.stringify({version:1,mint:MINT,scope:"Investigation only; no production data changed. This stage independently re-fetches every full-flow routed transaction from Helius RPC before gross buy/sell attribution.",method:"For each of the 6,327 Stage 94 full-flow candidates, freshly fetch getTransaction from Helius; require success, candidate wallet signer, candidate wallet is transfer authority on a PUNCH leg, every PUNCH edge is an exact parsed transferChecked amount, every edge's two token accounts plus PUNCH mint appear in the matching DEX swap instruction, and incoming/outgoing totals exactly match Stage 94.",summary,transactions:results},null,2));
console.log("Stage 96 targeted fresh RPC retry",JSON.stringify(summary,null,2));
if(confirmed.length!==candidates.length||summary.errors)throw Error("Some targeted Helius retries remain unresolved; do not merge them into ledger");
