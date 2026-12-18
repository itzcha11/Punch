import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const source=JSON.parse(fs.readFileSync("input/trade-attribution-stage80-signer-funding-audit.json","utf8"));
const candidates=source.results.filter(x=>!x.error);
const rpc=`https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){let last;for(let a=0;a<6;a++){try{const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No transaction");return j.result;}catch(e){last=e;if(a<5)await sleep(Math.min(1000*2**a,15000));}}throw last;}
const keyOf=k=>typeof k==="string"?k:k?.pubkey||null;
function normalize(ix,keys,inner=false){
 const accts=(ix.accounts||[]).map(a=>typeof a==="number"?keys[a]?.pubkey||keys[a]||String(a):keyOf(a)||String(a));
 return {programId:ix.programId||null,program:ix.program||null,parsed:ix.parsed||null,accounts:accts,data:ix.data||null,stackHeight:ix.stackHeight??null,inner};
}
let next=0,done=0;const results=new Array(candidates.length);
async function worker(){while(true){const i=next++;if(i>=candidates.length)return;const c=candidates[i];try{
 const tx=await getTx(c.signature),meta=tx.meta||{},msg=tx.transaction?.message||{},keys=msg.accountKeys||[],wallet=c.wallet;
 const atas=new Set([wallet]);
 for(const b of [...(meta.preTokenBalances||[]),...(meta.postTokenBalances||[])])if(b.owner===wallet&&keys[b.accountIndex])atas.add(keyOf(keys[b.accountIndex]));
 const all=[];
 for(const ix of msg.instructions||[])all.push(normalize(ix,keys,false));
 for(const group of meta.innerInstructions||[])for(const ix of group.instructions||[])all.push(normalize(ix,keys,true));
 const touched=all.filter(ix=>ix.accounts.some(a=>atas.has(a))||ix.accounts.includes(wallet));
 const byProgram={};for(const ix of all)byProgram[ix.programId||ix.program||"unknown"]=(byProgram[ix.programId||ix.program||"unknown"]||0)+1;
 results[i]={signature:c.signature,wallet,feePayer:c.feePayer,signers:c.signers,recipientTokenAccounts:[...atas].filter(x=>x!==wallet),walletMentionedInInstructions:all.some(ix=>ix.accounts.includes(wallet)),touchedInstructions:touched,allProgramCounts:byProgram,error:null};
 }catch(e){results[i]={signature:c.signature,wallet:c.wallet,error:String(e.message||e)};}
 done++;if(done%50===0||done===candidates.length)console.log("Inspected "+done+"/"+candidates.length);}}
await Promise.all(Array.from({length:4},worker));
const good=results.filter(x=>!x.error);
const stats={candidates:candidates.length,inspected:good.length,errors:results.length-good.length,recipientWalletAppearsInInstruction:good.filter(x=>x.walletMentionedInInstructions).length,uniqueRecipients:new Set(good.map(x=>x.wallet)).size,uniqueSigners:new Set(good.flatMap(x=>x.signers||[])).size,programs:Object.entries(good.flatMap(x=>Object.entries(x.allProgramCounts)).reduce((a,[k,v])=>(a[k]=(a[k]||0)+v,a),{})).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([program,count])=>({program,count})),productionChanges:0};
fs.writeFileSync("trade-attribution-stage81-instruction-account-audit.json",JSON.stringify({version:1,createdAt:new Date().toISOString(),scope:"Investigation only. No production holder, tier or reward changes.",method:"Re-fetch transactions and map outer/inner instruction account lists against each candidate recipient wallet and token accounts.",summary:stats,results}));
console.log("Stage 81 summary",JSON.stringify(stats,null,2));
