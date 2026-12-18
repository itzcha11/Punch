import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const bitget=JSON.parse(fs.readFileSync("input/stage84.json","utf8"));
const other=JSON.parse(fs.readFileSync("input/stage85.json","utf8"));
const PUNCH="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const PUMPSWAP="pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const known=new Set([PUMPSWAP,"DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH","JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4","proVF4pMXVaYqmy4NjniPh4pqKNfMmsihgd4wdkCX3u"]);
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decode58(s){let n=0n;for(const c of s){const d=alphabet.indexOf(c);if(d<0)throw Error("bad base58");n=n*58n+BigInt(d)}let h=n.toString(16);if(h.length%2)h="0"+h;const b=n===0n?Buffer.alloc(0):Buffer.from(h,"hex");let z=0;while(z<s.length&&s[z]==="1")z++;return Buffer.concat([Buffer.alloc(z),b])}
const candidates=[...bitget.transactions.map(x=>({...x,source:"Bitget"})),...other.transactions.map(x=>({...x,source:"Other"}))];
const rpc="https://mainnet.helius-rpc.com/?api-key="+KEY;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){let last;for(let a=0;a<8;a++){try{const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No result");return j.result}catch(e){last=e;if(a<7)await sleep(Math.min(1000*2**a,20000))}}throw last}
const keyOf=k=>typeof k==="string"?k:k?.pubkey||null;
const results=new Array(candidates.length);let next=0,done=0;
async function worker(){while(true){const i=next++;if(i>=candidates.length)return;const c=candidates[i];try{
 const tx=await getTx(c.signature),meta=tx.meta||{},msg=tx.transaction?.message||{},keys=msg.accountKeys||[];
 const atas=new Set([...(c.recipientTokenAccountAtIndex11?[c.account11]:[]),...(c.allProgramInstructions||[]).flatMap(x=>x.recipientAtaIndexes||[]).map(()=>null)].filter(Boolean));
 for(const b of [...(meta.preTokenBalances||[]),...(meta.postTokenBalances||[])])if(b.owner===c.wallet&&keys[b.accountIndex])atas.add(keyOf(keys[b.accountIndex]));
 const flatten=[];
 for(const ix of msg.instructions||[])flatten.push({...ix,inner:false});
 for(const group of meta.innerInstructions||[])for(const ix of group.instructions||[])flatten.push({...ix,inner:true});
 const mapped=flatten.map(ix=>{
  const ac=(ix.accounts||[]).map(a=>typeof a==="number"?keyOf(keys[a]):keyOf(a)||String(a));
  let dataHex=null;try{dataHex=decode58(ix.data||"").toString("hex")}catch{}
  return {programId:ix.programId||null,inner:ix.inner,accounts:ac,dataHex};
 });
 const swapIns=mapped.filter(ix=>known.has(ix.programId));
 const pump=swapIns.filter(ix=>ix.programId===PUMPSWAP);
 const pumpEvidence=pump.map(ix=>({discriminator:ix.dataHex?.slice(0,16)||null,accountCount:ix.accounts.length,punchMintIndexes:ix.accounts.flatMap((a,n)=>a===PUNCH?[n]:[]),recipientAtaIndexes:ix.accounts.flatMap((a,n)=>atas.has(a)?[n]:[]),walletIndexes:ix.accounts.flatMap((a,n)=>a===c.wallet?[n]:[]),documentedBuyExactQuoteIn:ix.dataHex?.startsWith("c62e1552b4d9e870")||false,documentedSell:ix.dataHex?.startsWith("33e685a4017f83ad")||false}));
 results[i]={signature:c.signature,wallet:c.wallet,source:c.source,success:!meta.err,punchDeltaRaw:c.punchDeltaRaw,candidatePunchAmountRaw:c.candidatePunchAmountRaw,exactPunchAmount:c.exactPunchAmount===true,positivePunchDelta:BigInt(c.punchDeltaRaw||"0")>0n,transferAuthority:c.transferAuthority||null,programInstructions:mapped.filter(ix=>ix.programId&&!ix.programId.startsWith("ComputeBudget")).map(ix=>({programId:ix.programId,inner:ix.inner,discriminator:ix.dataHex?.slice(0,16)||null,accountCount:ix.accounts.length,punchMintIndexes:ix.accounts.flatMap((a,n)=>a===PUNCH?[n]:[]),recipientAtaIndexes:ix.accounts.flatMap((a,n)=>atas.has(a)?[n]:[]),walletIndexes:ix.accounts.flatMap((a,n)=>a===c.wallet?[n]:[])})),knownSwapInstructions:swapIns.map(ix=>({programId:ix.programId,inner:ix.inner,discriminator:ix.dataHex?.slice(0,16)||null,accountCount:ix.accounts.length,punchMintIndexes:ix.accounts.flatMap((a,n)=>a===PUNCH?[n]:[]),recipientAtaIndexes:ix.accounts.flatMap((a,n)=>atas.has(a)?[n]:[]),walletIndexes:ix.accounts.flatMap((a,n)=>a===c.wallet?[n]:[])})),pumpSwapEvidence:pumpEvidence,confirmedByKnownSwap:pumpEvidence.some(x=>x.documentedBuyExactQuoteIn&&x.punchMintIndexes.length>0&&x.recipientAtaIndexes.length>0)&&!meta.err&&BigInt(c.punchDeltaRaw||"0")===BigInt(c.candidatePunchAmountRaw||"0")};
 }catch(e){results[i]={signature:c.signature,wallet:c.wallet,source:c.source,error:String(e.message||e)}}done++;if(done%10===0||done===candidates.length)console.log("Deep trace "+done+"/"+candidates.length)}}
await Promise.all(Array.from({length:8},worker));
const good=results.filter(x=>!x.error);
const summary={candidates:candidates.length,audited:good.length,errors:results.length-good.length,bitget:good.filter(x=>x.source==="Bitget").length,other:good.filter(x=>x.source==="Other").length,pumpSwapDocumentedBuy:good.filter(x=>x.pumpSwapEvidence?.some(y=>y.documentedBuyExactQuoteIn)).length,confirmedByKnownSwap:good.filter(x=>x.confirmedByKnownSwap).length,productionChanges:0};
fs.writeFileSync("trade-attribution-stage88-deep-route-trace.json",JSON.stringify({version:1,scope:"Investigation only; no production holder, tier or reward changes.",method:"Re-fetch all 33 unresolved candidates in one batch (8 concurrent workers, exponential retries); enumerate top-level and inner instructions; match candidate-owned PUNCH ATAs and PUNCH mint against known DEX program instructions, with documented PumpSwap BuyExactQuoteIn discriminator checks.",summary,transactions:results},null,2));
console.log("Stage 88 summary",JSON.stringify(summary,null,2));