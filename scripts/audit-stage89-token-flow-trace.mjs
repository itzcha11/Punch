import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const bitget=JSON.parse(fs.readFileSync("input/stage84.json","utf8"));
const other=JSON.parse(fs.readFileSync("input/stage85.json","utf8"));
const candidates=[...bitget.transactions.map(x=>({...x,source:"Bitget"})),...other.transactions.map(x=>({...x,source:"Other"}))];
const rpc="https://mainnet.helius-rpc.com/?api-key="+KEY;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){let last;for(let a=0;a<8;a++){try{const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}] }),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No result");return j.result}catch(e){last=e;if(a<7)await sleep(Math.min(1000*2**a,20000))}}throw last}
const keyOf=k=>typeof k==="string"?k:k?.pubkey||null;
const results=new Array(candidates.length);let next=0,done=0;
async function worker(){while(true){const i=next++;if(i>=candidates.length)return;const c=candidates[i];try{
 const tx=await getTx(c.signature),meta=tx.meta||{},msg=tx.transaction?.message||{},keys=msg.accountKeys||[];
 const instructions=[];
 for(const ix of msg.instructions||[])instructions.push({...ix,inner:false});
 for(const group of meta.innerInstructions||[])for(const ix of group.instructions||[])instructions.push({...ix,inner:true,outerIndex:group.index});
 const mapped=instructions.map(ix=>({programId:ix.programId||null,program:ix.program||null,inner:ix.inner,outerIndex:ix.outerIndex??null,parsedType:ix.parsed?.type||null,parsedInfo:ix.parsed?.info||null,accounts:(ix.accounts||[]).map(a=>typeof a==="number"?keyOf(keys[a]):keyOf(a)||String(a)),data:ix.data||null}));
 const punchBalances=[...(meta.preTokenBalances||[]),...(meta.postTokenBalances||[])].filter(b=>b.mint==="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump").map(b=>({accountIndex:b.accountIndex,account:keyOf(keys[b.accountIndex]),owner:b.owner||null,mint:b.mint,uiTokenAmount:b.uiTokenAmount||null,side:(meta.preTokenBalances||[]).includes(b)?"pre":"post"}));
 const tokenTransfers=mapped.filter(ix=>ix.parsedInfo&&(ix.parsedType==="transfer"||ix.parsedType==="transferChecked")).map(ix=>({programId:ix.programId,inner:ix.inner,outerIndex:ix.outerIndex,type:ix.parsedType,info:ix.parsedInfo}));
 results[i]={signature:c.signature,wallet:c.wallet,source:c.source,success:!meta.err,error:meta.err||null,expectedDestinationAta:c.account11||c.account5||null,expectedDestinationOwner:c.wallet,expectedPunchDeltaRaw:c.punchDeltaRaw||null,candidatePunchAmountRaw:c.candidatePunchAmountRaw||null,exactPunchAmount:c.exactPunchAmount===true,punchBalances,tokenTransfers,instructions:mapped};
 }catch(e){results[i]={signature:c.signature,wallet:c.wallet,source:c.source,error:String(e.message||e)}}done++;if(done%10===0||done===candidates.length)console.log("Flow trace "+done+"/"+candidates.length)}}
await Promise.all(Array.from({length:8},worker));
const good=results.filter(x=>!x.error);
const summary={candidates:candidates.length,audited:good.length,errors:results.length-good.length,bitget:good.filter(x=>x.source==="Bitget").length,other:good.filter(x=>x.source==="Other").length,withPunchBalanceAccounts:good.filter(x=>x.punchBalances?.length).length,withParsedTokenTransfers:good.filter(x=>x.tokenTransfers?.length).length,productionChanges:0};
fs.writeFileSync("trade-attribution-stage89-token-flow-trace.json",JSON.stringify({version:1,scope:"Investigation only; no production holder, tier or reward changes.",method:"Re-fetch 33 unresolved candidates; preserve complete top-level/inner instruction account keys, parsed token transfers, and PUNCH pre/post token-account balances to trace routed destination flow.",summary,transactions:results},null,2));
console.log("Stage 89 summary",JSON.stringify(summary,null,2));