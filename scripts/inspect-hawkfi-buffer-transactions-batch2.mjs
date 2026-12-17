const API_KEY = process.env.HELIUS_API_KEY;
if (!API_KEY) throw new Error("HELIUS_API_KEY is not configured");
const BUFFER = "GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd";
const BEFORE = "2J81qZvJmpnbjpAyEiEXrD7qHiNp14AJ6UW5rKC13fCJxST1Q9HzYKhW4vGwg6zbpyy1iNaM3oJFj8G9Hb8ZmCpK";
const ALREADY_INSPECTED_OLDEST = 20;
const BATCH_SIZE = 10;
const RPC = `https://mainnet.helius-rpc.com/?api-key=${API_KEY}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function rpc(method, params) {
  for (let attempt=0; attempt<8; attempt++) {
    const response = await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:method,method,params}),signal:AbortSignal.timeout(60000)});
    if (response.status===429 || response.status===503) {
      const retryAfter=Number(response.headers.get("retry-after"));
      const delay=Number.isFinite(retryAfter)&&retryAfter>0 ? retryAfter*1000 : Math.min(30000,2000*(2**attempt));
      console.log(`Helius ${response.status}; retrying ${method} after ${delay}ms (attempt ${attempt+1}/8)`);
      await sleep(delay);
      continue;
    }
    if (!response.ok) throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0,300)}`);
    const payload=await response.json();
    if(payload.error) throw new Error(`Helius RPC ${method}: ${JSON.stringify({code:payload.error.code,message:payload.error.message})}`);
    return payload.result;
  }
  throw new Error(`Helius rate limit persisted after retries for ${method}`);
}
const page=await rpc("getSignaturesForAddress",[BUFFER,{before:BEFORE,limit:1000,commitment:"finalized"}]);
const selected=page.slice(-(ALREADY_INSPECTED_OLDEST+BATCH_SIZE),-ALREADY_INSPECTED_OLDEST);
if(selected.length!==BATCH_SIZE) throw new Error(`Expected ${BATCH_SIZE} signatures, got ${selected.length}`);
const transactions=[];
for(const row of selected){
  const tx=await rpc("getTransaction",[row.signature,{encoding:"json",commitment:"finalized",maxSupportedTransactionVersion:0}]);
  transactions.push({signature:row.signature,slot:row.slot,transaction:tx});
  await sleep(1500);
}
const out={buffer:BUFFER,batch:"10 transactions immediately newer than the 20 oldest already inspected; bounded retry for provider rate limits",page2Indexes:{start:page.length-ALREADY_INSPECTED_OLDEST-BATCH_SIZE,endExclusive:page.length-ALREADY_INSPECTED_OLDEST},count:transactions.length,transactions};
await(await import("node:fs/promises")).writeFile("hawkfi-buffer-transactions-batch2.json",JSON.stringify(out,null,2));
console.log(JSON.stringify({buffer:BUFFER,count:transactions.length,first:{slot:transactions[0]?.slot,signature:transactions[0]?.signature},last:{slot:transactions.at(-1)?.slot,signature:transactions.at(-1)?.signature},nullTransactions:transactions.filter(x=>!x.transaction).length},null,2));
