const API_KEY = process.env.HELIUS_API_KEY;
if (!API_KEY) throw new Error("HELIUS_API_KEY is not configured");
const BUFFER = "GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd";
const BEFORE = "2J81qZvJmpnbjpAyEiEXrD7qHiNp14AJ6UW5rKC13fCJxST1Q9HzYKhW4vGwg6zbpyy1iNaM3oJFj8G9Hb8ZmCpK";
const RPC = `https://mainnet.helius-rpc.com/?api-key=${API_KEY}`;
async function rpc(method, params) {
  const response = await fetch(RPC, {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:method,method,params}),signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0,300)}`);
  const payload = await response.json();
  if (payload.error) throw new Error(`Helius RPC ${method}: ${JSON.stringify({code:payload.error.code,message:payload.error.message})}`);
  return payload.result;
}
// Re-read page 2, then select its 20 oldest transactions to inspect initialization and early writes.
const page = await rpc("getSignaturesForAddress",[BUFFER,{before:BEFORE,limit:1000,commitment:"finalized"}]);
const selected = page.slice(-20);
const transactions = [];
for (const row of selected) {
  const tx = await rpc("getTransaction",[row.signature,{encoding:"json",commitment:"finalized",maxSupportedTransactionVersion:0}]);
  transactions.push({signature:row.signature,slot:row.slot,transaction:tx});
}
const out = {buffer:BUFFER,selection:"20 oldest signatures from completed page 2",count:transactions.length,transactions};
await (await import("node:fs/promises")).writeFile("hawkfi-buffer-earliest-transactions.json",JSON.stringify(out,null,2));
const summary = transactions.map(({signature,slot,transaction}) => ({
  signature,slot,found:Boolean(transaction),
  error:transaction?.meta?.err ?? null,
  accountKeys:transaction?.transaction?.message?.accountKeys ?? [],
  instructions:(transaction?.transaction?.message?.instructions ?? []).map((ix,index)=>({index,programIdIndex:ix.programIdIndex,accounts:ix.accounts,data:ix.data})),
  innerInstructionGroups:transaction?.meta?.innerInstructions?.length ?? 0
}));
console.log(JSON.stringify({buffer:BUFFER,count:transactions.length,firstSlot:transactions[0]?.slot,lastSlot:transactions.at(-1)?.slot,summary},null,2));
