import fs from "node:fs";
const KEY=process.env.HELIUS_API_KEY;
if(!KEY) throw new Error("HELIUS_API_KEY missing");
const candidates=[{"signature":"ZG2NnciWR4ccYWP3xa4TufjZQdUbWnhxPk6nKdhgDBYABA8AEVL91iZ1pMFM5S6NKFybJYX7SjxVj8MH3siRiKb","wallet":"4h5zVfXKgCRy519NhoRZAVzUzabyfzGgFB3xqqJfmry3","direction":"buy"},{"signature":"5vqaTsjwgxxcCAQy5pgxxjRHqGRMg1k3CQbon8gwJArHRadkgPKWYoK74tDDWzFAEb2nMbB6xkxbAk1pDXAafX41","wallet":"4VpRAun1ZMFYrCwZq3FcDuxdZso277rEGXqXZ2tzdvCT","direction":"buy"},{"signature":"2Vd9W4iw7T7Y7g34YVa3MhQokrqhpcbhoUABwZJ74AMrtTT9kwTLj2cCM7XrHyMVCkiLhmcoRNFCXhsQHT2RotEY","wallet":"6embkH5te4kC2JSUQ8bhR93Pq2CSaPuciUTLK75DfSH2","direction":"sell"},{"signature":"44oTtHTs1bcocbiBEKFeCuH1pJo6q8tVr5EbhDJseS1fwP8d9V4QfGQp1KKTmvrio13LcttuyEJa5o4Gts19ynGK","wallet":"2xSEwnahFSWsUxZmwPAMVXUbyTFfwhQDGSvu4q2ZvBGe","direction":"sell"},{"signature":"56k2VDoe4ErFYfDkx9ao1z9WWmwEiXZjkEfzrkR59jhedDg9BrsBXfc3mqyjiDq7Xhp9Mt9VnQzQ3ttigDBiP63W","wallet":"4h5zVfXKgCRy519NhoRZAVzUzabyfzGgFB3xqqJfmry3","direction":"sell"},{"signature":"2jTvBm4MtPZmzRaJHaDcM1RNQ34ihDVP346vD9aA1XNAioQpF891Kdke4RHJjdBDxdXb7cC1tZ2SinQbhBvyCyB7","wallet":"AMEnxarFswUnxLBuXNF6wMgArZgpntxn8EmxLseino6U","direction":"buy"},{"signature":"3DPAYXk8fHZmLV9emqBr8FrVSNsdJkjLCJbTuFCWAAu8K3Q5sHBhSHZr9KsEVVV6AdVMw8BPvUhsEQr2KFAsKv3P","wallet":"DZ4YQGtXBWJfTST5VvcyiwRiFS4ta23Q3Ta5mph3nrDK","direction":"buy"},{"signature":"5n7FzQSA34PAtDXPQp3g6TC34bkhXsk6XTVudTe7Ha33roqMdSVquPBrAJHgaZsL7UqP2qwZF2jM22JqdHsKHGTi","wallet":"DZ4YQGtXBWJfTST5VvcyiwRiFS4ta23Q3Ta5mph3nrDK","direction":"sell"},{"signature":"3h27K1tnFaYLDLJKTmRY99usLAEx2EQY7K3Fchqd7twZwYpAR94R7hCr5EQsegV7RJQjrEWWfPqzSQoKEsvdkgBh","wallet":"4h5zVfXKgCRy519NhoRZAVzUzabyfzGgFB3xqqJfmry3","direction":"sell"},{"signature":"mjgGbsxzkaMxyGCnr3xauRQQaXVs1ZjCQUay5MYY2aJ4Kx6g3WLRvQvAbnjtAhmgt7hBepkVQvZ3uAFkNym5vGC","wallet":"ACjrgdxaFUHeHUtcn29U5Mi7h7EbTr3vmFPtnzHT6Y5f","direction":"buy"},{"signature":"4WDmeRBMbdM8dxaBDR2xphgh2SF7b8QvidCCJUTi34R4uquKpwqJp9fnGcQLdG4ixsDRHMCjk45CwAd1CiX7XLWy","wallet":"DZ4YQGtXBWJfTST5VvcyiwRiFS4ta23Q3Ta5mph3nrDK","direction":"sell"},{"signature":"4gRNf3YKqrtjCvFHeZhEoBR8KYnbdECKdKY4uSyTKKmz5vVsvu4MyiDKK1QS3qKn5MiU4T22VjkqoT7hf9AiGJK9","wallet":"ACjrgdxaFUHeHUtcn29U5Mi7h7EbTr3vmFPtnzHT6Y5f","direction":"sell"},{"signature":"5DzHQPjd2PSTJrYLWj8meg974gDsQDYXmKSEsn95h3fTBgjbg3L9KXFCZe8eK46qxSpkzRyP1GYMUSwwr1FRhj1a","wallet":"CJMU4G1vA6p6aVYpSJqxEGGpythHJ7J9fX2awcFdqGk7","direction":"buy"},{"signature":"5C182U7FGmTxWHYHC9mJApoKfXTdAydiMHbffwqoA61Q7cTPcUGQDrFycTAPTqAijyVtmMBRPixbnhkjf5MBD2XK","wallet":"4UCxXsiy4btkD8FQyiDxikXoJXXfoXTMSNa5jMNuGPkD","direction":"buy"},{"signature":"2mbQAE3QB3NrezTKc1fHjfLiDLD7rBqK67azonFq6LRUTqQBsWN5ptheXs68iAbHudrH95sgxtn8bAuTh4AQ139f","wallet":"CxBnUb8TbQHYRNXTkVsAoeqvmCG42ko2vcWKFZsnrEdT","direction":"buy"},{"signature":"2tZDjNMnet5WbMejNBXEfzXrrY1hnA6gnaoVtiW195WGM1NSoVtXWWefaduoqUooTVJqcxFtKrMGoUrLmc8dfqXs","wallet":"CxBnUb8TbQHYRNXTkVsAoeqvmCG42ko2vcWKFZsnrEdT","direction":"sell"},{"signature":"4RUUu6voiBB5XkvjnvZy8kqoggAq7o1ANaPZEm8Co4JPxbrS4kF8kHMig5C7maHPLQF9mswCWW4owsz72QyjaCVb","wallet":"5CxwcFAwDKJEmNi99Jhd4FP15XNbxAeGqDRT9jGLd83e","direction":"sell"},{"signature":"2g45VFw9fQ74nK3WH7bqNDAxk8WshbV39UZtTKxHspMGBda34jz8ySHKqXXfwdWabosjSVBojz9YbP6aHVS6pEz1","wallet":"3VpF5bwPhwmjYVjhoCudpE8wNTfake5ULo4cTEFydzZR","direction":"sell"},{"signature":"663sC7BQPzaEhbrKDBYQmvVA6Umj74BTD9C3VY59RRa1zRgpH6GBZkrrRdmbunfhNrF1Nhgg7oHAiwG6qmHAyFts","wallet":"39PjmB5kkngK6zp8wYc7imgPHvRrQN4ARZNH26f9wvJN","direction":"buy"},{"signature":"FVkRCi77sYUwbsK4vCAWcSvZEvF1nuttqUFXHKKB95pMYUoRDupgDnf3ev9moViqpc93yTzxCDTTCU9j8HpEtzx","wallet":"4UCxXsiy4btkD8FQyiDxikXoJXXfoXTMSNa5jMNuGPkD","direction":"buy"},{"signature":"5vn35uXkABdFzw6XwJRwrPsDRGSoaxX3SvbMbWYo7on2LUVJFmf58cz9uJxJ5UpNPzFEjJDKt7EFjyTPYoESRbpf","wallet":"4UCxXsiy4btkD8FQyiDxikXoJXXfoXTMSNa5jMNuGPkD","direction":"buy"},{"signature":"3eoJeq1BiAsnjgen6eBPset4kim8sRPa9LuKDChKeNrqKfpfGcgBY9dauPUbqU5VKSv5pjKstFLtSrA7X6hdVLxE","wallet":"4UCxXsiy4btkD8FQyiDxikXoJXXfoXTMSNa5jMNuGPkD","direction":"buy"}];
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const B58="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decodeBase58(value){
 let n=0n;for(const ch of value){const digit=B58.indexOf(ch);if(digit<0)throw new Error("Invalid base58");n=n*58n+BigInt(digit);}
 const bytes=[];while(n>0n){bytes.unshift(Number(n&255n));n>>=8n;}
 let zeros=0;while(zeros<value.length&&value[zeros]==="1")zeros++;
 return Uint8Array.from([...Array(zeros).fill(0),...bytes]);
}
function encodeBase58(bytes){
 let n=0n;for(const b of bytes)n=(n<<8n)+BigInt(b);
 let out="";while(n>0n){const rem=Number(n%58n);out=B58[rem]+out;n/=58n;}
 let zeros=0;while(zeros<bytes.length&&bytes[zeros]===0)zeros++;
 return "1".repeat(zeros)+(out|| (zeros?"":"1"));
}
function decodeEd25519(ix){
 const raw=decodeBase58(ix.data||"");if(raw.length<16)return [];
 const count=raw[0],out=[];
 for(let i=0;i<count;i++){
  const o=2+i*14;if(raw.length<o+14)continue;
  const sigOffset=raw[o]|(raw[o+1]<<8),pubOffset=raw[o+4]|(raw[o+5]<<8),msgOffset=raw[o+8]|(raw[o+9]<<8),msgLength=raw[o+10]|(raw[o+11]<<8);
  out.push({publicKey:encodeBase58(raw.slice(pubOffset,pubOffset+32)),message:Buffer.from(raw.slice(msgOffset,msgOffset+msgLength)).toString("utf8"),signatureBytes:raw.slice(sigOffset,sigOffset+64).length});
 }
 return out;
}
const rpcUrl=`https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getTx(signature){
 let last;
 for(let attempt=0;attempt<5;attempt++){
  try{
   const res=await fetch(rpcUrl,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:signature,method:"getTransaction",params:[signature,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}]}),signal:AbortSignal.timeout(30000)});
   if(res.status===429||res.status>=500) throw new Error("Helius RPC HTTP "+res.status);
   if(!res.ok) throw new Error("Helius RPC HTTP "+res.status);
   const p=await res.json(); if(p.error) throw new Error(p.error.message); if(!p.result) throw new Error("Transaction not found"); return p.result;
  }catch(e){last=e;if(attempt<4)await sleep(Math.min(1000*2**attempt,10000));}
 }
 throw last;
}
const rows=[];
for(let i=0;i<candidates.length;i++){
 const c=candidates[i];
 try{
  const tx=await getTx(c.signature);
  const meta=tx.meta||{};
  const balances=[...(meta.preTokenBalances||[]),...(meta.postTokenBalances||[])];
  const ownerBalances=balances.filter(b=>b.mint===MINT&&b.owner===c.wallet);
  const ownedPre=meta.preTokenBalances||[],ownedPost=meta.postTokenBalances||[];
  const ownedByMint=new Map();
  for(const [side,list] of [["pre",ownedPre],["post",ownedPost]])for(const b of list.filter(x=>x.owner===c.wallet)){
   const entry=ownedByMint.get(b.mint)||{mint:b.mint,pre:0n,post:0n};
   entry[side]+=BigInt(b.uiTokenAmount?.amount||"0");ownedByMint.set(b.mint,entry);
  }
  const ownerTokenBalanceDeltas=[...ownedByMint.values()].map(x=>({mint:x.mint,preAmount:x.pre.toString(),postAmount:x.post.toString(),deltaAmount:(x.post-x.pre).toString()}));
  const accountKeys=(tx.transaction?.message?.accountKeys||[]).map(k=>typeof k==="string"?k:k.pubkey);
  const instructions=tx.transaction?.message?.instructions||[];
  const inner=(meta.innerInstructions||[]).flatMap(x=>x.instructions||[]);
  const allInstructions=[...instructions,...inner];
  const programIds=[...new Set(allInstructions.map(x=>x.programId).filter(Boolean))];
  const ownerIndex=accountKeys.indexOf(c.wallet);
  const allKeys=tx.transaction?.message?.accountKeys||[];
  const describeInstruction=(ix,level,outerIndex)=>{
   const accountRefs=(ix.accounts||[]).map(a=>{
    const key=typeof a==="number"?accountKeys[a]:typeof a==="string"?a:a?.pubkey||String(a);
    return {pubkey:key||null,index:typeof a==="number"?a:accountKeys.indexOf(key)};
   });
   return {level,outerIndex,programId:ix.programId||null,program:ix.program||null,parsedType:ix.parsed?.type||null,parsedInfo:ix.parsed?.info||null,accounts:accountRefs,data:ix.data||null};
  };
  const tokenAccountEvidence=ownerBalances.map(b=>({accountIndex:b.accountIndex,tokenAccount:accountKeys[b.accountIndex]||null,accountKeyMetadata:allKeys[b.accountIndex]||null,uiTokenAmount:b.uiTokenAmount}));
  const instructionEvidence=[
   ...instructions.map((ix,i)=>describeInstruction(ix,"top-level",i)),
   ...inner.flatMap((ix,i)=>describeInstruction(ix,"inner",i))
  ];
  rows.push({signature:c.signature,wallet:c.wallet,expectedDirection:c.direction,ownerTokenBalanceDeltas,feePayer:accountKeys[0]||null,walletIsFeePayer:accountKeys[0]===c.wallet,walletInAccountKeys:ownerIndex>=0,ownerPunchBalanceEntries:tokenAccountEvidence,topLevelInstructionCount:instructions.length,innerInstructionCount:inner.length,programIds,instructionEvidence,transactionError:meta.err||null,error:null});
 }catch(e){rows.push({signature:c.signature,wallet:c.wallet,expectedDirection:c.direction,error:String(e.message||e)});}
 console.log("Fetched "+(i+1)+"/"+candidates.length);
}
for(const row of rows){
 const edInstructions=(row.instructionEvidence||[]).filter(ix=>ix.programId==="Ed25519SigVerify111111111111111111111111111");
 row.ed25519Authorizations=edInstructions.flatMap(ix=>decodeEd25519(ix)).map(x=>({...x,matchesCandidateWallet:x.publicKey===row.wallet,verifiedOnChain:!row.transactionError}));
 row.candidateWalletSignedAuthorization=row.ed25519Authorizations.some(x=>x.matchesCandidateWallet&&x.verifiedOnChain);
 row.signedAuthorizationMessages=row.ed25519Authorizations.filter(x=>x.matchesCandidateWallet).map(x=>x.message);
 row.authorizationAmounts=row.signedAuthorizationMessages.map(message=>{
  const fields=Object.fromEntries(message.split("|").slice(1).map(part=>{const i=part.indexOf("=");return i<0?["", ""]:[part.slice(0,i),part.slice(i+1)];}));
  const mint=fields.m||null;
  const amount=fields.t||null;
  const delta=row.ownerTokenBalanceDeltas.find(x=>x.mint===mint);
  return {mint,amountRaw:amount,ownerBalanceDeltaRaw:delta?.deltaAmount??null,exactSpendMatch:!!amount&&!!delta&&delta.deltaAmount===(-BigInt(amount)).toString()};
 });
}
const accountAddresses=[...new Set(rows.flatMap(r=>(r.ownerPunchBalanceEntries||[]).map(b=>b.tokenAccount).filter(Boolean)))];
const accountDetails=[];
for(let i=0;i<accountAddresses.length;i++){
 const address=accountAddresses[i];
 try{
  const response=await fetch(rpcUrl,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:address,method:"getAccountInfo",params:[address,{encoding:"jsonParsed",commitment:"confirmed"}]}),signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw new Error("Helius RPC HTTP "+response.status);
  const payload=await response.json();if(payload.error)throw new Error(payload.error.message);
  const value=payload.result?.value;const parsed=value?.data?.parsed?.info||{};
  accountDetails.push({address,exists:!!value,accountProgramOwner:value?.owner||null,lamports:value?.lamports??null,tokenMint:parsed.mint||null,tokenAccountOwner:parsed.owner||null,delegate:parsed.delegate||null,delegatedAmount:parsed.delegatedAmount||null,state:parsed.state||null,isNative:parsed.isNative??null,error:null});
 }catch(e){accountDetails.push({address,error:String(e.message||e)});}
 console.log("Inspected token account "+(i+1)+"/"+accountAddresses.length);
}
const output={version:3,createdAt:new Date().toISOString(),method:"Independent raw Solana getTransaction RPC cross-check of the 22 Stage 75 Blix owner-level matches. Captures fee payer, all message account keys, PUNCH token-account addresses, parsed token transfer/swap instruction roles, and raw instruction account references. Decodes Ed25519 verification instructions and checks whether the candidate wallet public key signed the transaction authorization message. Successful transaction execution means the on-chain Ed25519 verification passed.",summary:{requested:candidates.length,fetched:rows.filter(x=>!x.error).length,failed:rows.filter(x=>x.error).length,uniquePunchTokenAccounts:accountAddresses.length,tokenAccountsFetched:accountDetails.filter(x=>x.exists).length,tokenAccountsWithDelegate:accountDetails.filter(x=>x.delegate).length,walletIsFeePayer:rows.filter(x=>x.walletIsFeePayer).length,walletPresentInAccountKeys:rows.filter(x=>x.walletInAccountKeys).length,ownerPunchBalanceEvidence:rows.filter(x=>x.ownerPunchBalanceEntries?.length).length,candidateWalletSignedAuthorization:rows.filter(x=>x.candidateWalletSignedAuthorization).length,ed25519AuthorizationCount:rows.reduce((n,x)=>n+(x.ed25519Authorizations?.length||0),0),signedPunchSellAmountMatches:rows.filter(x=>x.expectedDirection==="sell"&&x.authorizationAmounts.some(a=>a.mint===MINT&&a.exactSpendMatch)).length,signedInputAmountMatches:rows.filter(x=>x.authorizationAmounts.some(a=>a.exactSpendMatch)).length},rows,accountDetails};
fs.writeFileSync("trade-attribution-stage76-helius-role-crosscheck.json",JSON.stringify(output));
console.log(JSON.stringify(output.summary,null,2));
