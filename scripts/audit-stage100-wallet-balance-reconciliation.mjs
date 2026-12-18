import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY)throw new Error("HELIUS_API_KEY missing");
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const input=JSON.parse(fs.readFileSync("input/stage98/trade-attribution-stage98-partial-flow-diagnosis.json","utf8"));
if(input.mint!==MINT||input.findings.length!==23)throw new Error("Stage 98 input validation failed");
const rpc="https://mainnet.helius-rpc.com/?api-key="+KEY;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(sig){let last;for(let a=0;a<8;a++){try{const r=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:sig,method:"getTransaction",params:[sig,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("HTTP "+r.status);const j=await r.json();if(j.error)throw Error(j.error.message);if(!j.result)throw Error("No result");return j.result}catch(e){last=e;if(a<7)await sleep(Math.min(1000*2**a,12000))}}throw last}
function labelsByProgram(logs){const stack=[],map=new Map();for(const line of logs||[]){const m=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) invoke \\[(\\d+)\\]/);if(m){const d=Number(m[2]);stack.length=Math.max(0,d-1);stack[d-1]=m[1];continue}const l=line.match(/^Program log: Instruction:\\s*([A-Za-z0-9_]+)/i);if(l){const id=stack[stack.length-1];if(id){if(!map.has(id))map.set(id,[]);map.get(id).push(l[1])}continue}const e=line.match(/^Program ([1-9A-HJ-NP-Za-km-z]+) (?:success|failed)/);if(e){const i=stack.lastIndexOf(e[1]);if(i>=0)stack.length=i}}return map}
const findings=[];
for(const item of input.findings){
 const tx=await getTx(item.signature),meta=tx.meta||{},msg=tx.transaction?.message||{};
 const pre=meta.preTokenBalances||[],post=meta.postTokenBalances||[];
 const owners=new Map(),balances={pre:0n,post:0n},accounts=new Set();
 for(const [side,list] of [["pre",pre],["post",post]])for(const b of list){if(b.mint!==MINT)continue;const account=(tx.transaction?.message?.accountKeys||[])[b.accountIndex];const pubkey=typeof account==="string"?account:account?.pubkey;if(pubkey)owners.set(pubkey,b.owner||owners.get(pubkey)||null);if(b.owner===item.wallet){accounts.add(pubkey);balances[side]+=BigInt(b.uiTokenAmount?.amount||"0")}}
 const transfers=[];
 const top=(msg.instructions||[]).map((ix,index)=>({ix,index,inner:false}));
 for(const group of meta.innerInstructions||[])for(const ix of group.instructions||[])top.push({ix,index:group.index,inner:true});
 const labels=labelsByProgram(meta.logMessages||[]);
 for(const row of top){const p=row.ix.parsed||{},info=p.info||{};if(p.type!=="transferChecked"||info.mint!==MINT)continue;const src=info.source,dst=info.destination;const sourceOwner=owners.get(src)||null,destinationOwner=owners.get(dst)||null;let direction=null;if(destinationOwner===item.wallet)direction="incoming";else if(sourceOwner===item.wallet)direction="outgoing";if(!direction)continue;transfers.push({direction,amountRaw:String(info.tokenAmount?.amount||"0"),source:src,destination:dst,authority:info.authority||null,sourceOwner,destinationOwner,programId:row.ix.programId||null,parentIndex:row.index,inner:row.inner,parentLabels:labels.get(row.ix.programId)||[]})}
 const incoming=transfers.filter(x=>x.direction==="incoming"),outgoing=transfers.filter(x=>x.direction==="outgoing");
 const inRaw=incoming.reduce((n,x)=>n+BigInt(x.amountRaw),0n),outRaw=outgoing.reduce((n,x)=>n+BigInt(x.amountRaw),0n);
 const preRaw=balances.pre,postRaw=balances.post,delta=postRaw-preRaw;
 const signerKeys=(msg.accountKeys||[]).filter((x,i)=>typeof x==="object"?x.signer:i<(msg.header?.numRequiredSignatures||0)).map(x=>typeof x==="string"?x:x.pubkey);
 findings.push({signature:item.signature,wallet:item.wallet,slot:tx.slot,success:!meta.err,signerMatch:signerKeys.includes(item.wallet),signers:signerKeys,tokenAccounts:[...accounts],preWalletPunchRaw:preRaw.toString(),postWalletPunchRaw:postRaw.toString(),walletNetDeltaRaw:delta.toString(),incomingRaw:inRaw.toString(),outgoingRaw:outRaw.toString(),transferNetRaw:(inRaw-outRaw).toString(),netDeltaMatchesTransfers:delta===inRaw-outRaw,exactIncomingExpected:inRaw.toString()===item.expectedIncomingRaw,exactOutgoingExpected:outRaw.toString()===item.expectedOutgoingRaw,expectedIncomingRaw:item.expectedIncomingRaw,expectedOutgoingRaw:item.expectedOutgoingRaw,transferCount:transfers.length,incomingCount:incoming.length,outgoingCount:outgoing.length,transfers,routePrograms:[...new Set(transfers.flatMap(x=>x.parentLabels.map(l=>x.programId+":"+l)))]});
}
const summary={transactions:findings.length,successful:findings.filter(x=>x.success).length,signerMatches:findings.filter(x=>x.signerMatch).length,withWalletTokenBalanceMetadata:findings.filter(x=>x.tokenAccounts.length>0).length,netDeltaMatchesTransferFlow:findings.filter(x=>x.netDeltaMatchesTransfers).length,exactExpectedIncoming:findings.filter(x=>x.exactIncomingExpected).length,exactExpectedOutgoing:findings.filter(x=>x.exactOutgoingExpected).length,allThreeChecksMatch:findings.filter(x=>x.netDeltaMatchesTransfers&&x.exactIncomingExpected&&x.exactOutgoingExpected).length,productionChanges:0};
fs.writeFileSync("trade-attribution-stage100-wallet-balance-reconciliation.json",JSON.stringify({version:1,mint:MINT,scope:"Investigation only; fresh Helius RPC token-balance reconciliation for the 23 Stage 98 partial transactions. No production changes.",method:"For each wallet, aggregate pre/post PUNCH token balances from Helius metadata by token-account owner; independently classify parsed transferChecked PUNCH legs using source/destination token-account owners; compare wallet net balance delta with incoming minus outgoing transfer amounts and Stage 94 expected amounts.",summary,findings},null,2));
console.log("Stage 100 wallet balance reconciliation",JSON.stringify(summary,null,2));
if(findings.some(x=>!x.success||!x.signerMatch))throw Error("Stage 100 found failed transaction or signer mismatch");
