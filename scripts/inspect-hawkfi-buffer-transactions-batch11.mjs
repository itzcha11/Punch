const API_KEY=process.env.HELIUS_API_KEY;
if(!API_KEY) throw new Error("HELIUS_API_KEY is not configured");
const BUFFER="GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd";
const BEFORE="2J81qZvJmpnbjpAyEiEXrD7qHiNp14AJ6UW5rKC13fCJxST1Q9HzYKhW4vGwg6zbpyy1iNaM3oJFj8G9Hb8ZmCpK";
const INSPECTED_OLDEST=190, BATCH_SIZE=20;
const RPC=`https://mainnet.helius-rpc.com/?api-key=${API_KEY}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function rpc(method,params){
 for(let attempt=0;attempt<8;attempt++){
  const response=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:method,method,params}),signal:AbortSignal.timeout(60000)});
  if(response.status===429||response.status===503){
   const ra=Number(response.headers.get("retry-after"));
   const delay=Number.isFinite(ra)&&ra>0?ra*1000:Math.min(30000,3000*(2**attempt));
   console.log(`Helius ${response.status}; retry in ${delay}ms`); await sleep(delay); continue;
  }
  if(!response.ok) throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0,300)}`);
  const p=await response.json();
  if(p.error) throw new Error(`Helius RPC ${method}: ${JSON.stringify({code:p.error.code,message:p.error.message})}`);
  return p.result;
 }
 throw new Error(`Helius rate limit persisted for ${method}`);
}
const page=await rpc("getSignaturesForAddress",[BUFFER,{before:BEFORE,limit:1000,commitment:"finalized"}]);
const selected=page.slice(-(INSPECTED_OLDEST+BATCH_SIZE),-INSPECTED_OLDEST);
if(selected.length!==BATCH_SIZE) throw new Error(`Expected ${BATCH_SIZE}, got ${selected.length}`);
const transactions=[];
for(const row of selected){
 const tx=await rpc("getTransaction",[row.signature,{encoding:"json",commitment:"finalized",maxSupportedTransactionVersion:0}]);
 transactions.push({signature:row.signature,slot:row.slot,transaction:tx});
 await sleep(2000);
}
const out={buffer:BUFFER,batch:"20 transactions immediately newer than the 190 oldest already inspected",page2Indexes:{start:page.length-INSPECTED_OLDEST-BATCH_SIZE,endExclusive:page.length-INSPECTED_OLDEST},count:transactions.length,transactions};
await(await import("node:fs/promises")).writeFile("hawkfi-buffer-transactions-batch11.json",JSON.stringify(out,null,2));
console.log(JSON.stringify({count:transactions.length,first:{slot:transactions[0]?.slot,signature:transactions[0]?.signature},last:{slot:transactions.at(-1)?.slot,signature:transactions.at(-1)?.signature},nullTransactions:transactions.filter(x=>!x.transaction).length},null,2));
