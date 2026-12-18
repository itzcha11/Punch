import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is missing");
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const DECIMALS = 6;
const INPUT = "input/stage106/trade-attribution-stage106-holder-trade-join.json";
const prior = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (prior.mint !== MINT || prior.holders?.length !== 1353) throw new Error("Stage 106 holder join is missing or incomplete");

const OFFSET = Number(process.env.HOLDER_OFFSET || 300);
const HOLDER_LIMIT = Number(process.env.HOLDER_LIMIT || 100);
const SIGNATURE_LIMIT = Number(process.env.SIGNATURE_LIMIT || 25);
if (!Number.isInteger(OFFSET) || OFFSET < 20 || !Number.isInteger(HOLDER_LIMIT) || HOLDER_LIMIT < 1 || !Number.isInteger(SIGNATURE_LIMIT) || SIGNATURE_LIMIT < 1 || SIGNATURE_LIMIT > 100) throw new Error("Invalid batch settings");
const targets = prior.holders.slice(OFFSET, OFFSET + HOLDER_LIMIT);
if (!targets.length) throw new Error("No holders selected for this Stage 115 batch");

const rpc = "https://mainnet.helius-rpc.com/?api-key=" + KEY;
const parsedEndpoint = "https://mainnet.helius-rpc.com/v1/parsed-events/transactions?api-key=" + KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function rpcCall(method, params, label) {
  let last;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(rpc, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({jsonrpc:"2.0",id:label,method,params}), signal:AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error("HTTP " + response.status + ": " + (await response.text()).slice(0,300));
      const body = await response.json();
      if (body.error) throw new Error(body.error.message || JSON.stringify(body.error));
      return body.result;
    } catch (error) {
      last = error;
      if (attempt < 6) await sleep(Math.min(1000 * (2 ** attempt), 15000));
    }
  }
  throw new Error(method + " failed for " + label + ": " + String(last?.message || last));
}
async function parsedBatch(signatures, batchNo) {
  let last;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(parsedEndpoint, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({transactions:signatures}), signal:AbortSignal.timeout(45000) });
      if (!response.ok) throw new Error("HTTP " + response.status + ": " + (await response.text()).slice(0,300));
      const body = await response.json();
      if (!Array.isArray(body)) throw new Error("Parsed Events returned a non-array response");
      return body;
    } catch (error) {
      last = error;
      if (attempt < 6) await sleep(Math.min(1000 * (2 ** attempt), 15000));
    }
  }
  throw new Error("Parsed Events batch " + batchNo + " failed: " + String(last?.message || last));
}
const fmt = raw => Number(raw) / (10 ** DECIMALS);
const holders = [];
const bySignature = new Map();
for (let i=0; i<targets.length; i++) {
  const holder = targets[i];
  console.log("Stage 115 inspecting holder", OFFSET+i+1, "of", prior.holders.length, holder.wallet);
  const signatures = await rpcCall("getSignaturesForAddress", [holder.wallet,{limit:SIGNATURE_LIMIT}], "stage115-sigs-"+(OFFSET+i));
  if (!Array.isArray(signatures)) throw new Error("Malformed signature list for "+holder.wallet);
  const movements = [];
  for (let j=0; j<signatures.length; j++) {
    const signature = signatures[j].signature;
    const tx = await rpcCall("getTransaction", [signature,{encoding:"jsonParsed",commitment:"confirmed",maxSupportedTransactionVersion:1}], "stage115-tx-"+(OFFSET+i)+"-"+j);
    if (!tx?.meta) {
      movements.push({signature,status:"transaction_unavailable"});
      await sleep(100);
      continue;
    }
    if (tx.meta.err != null) {
      movements.push({signature,slot:tx.slot,blockTime:tx.blockTime||null,status:"failed_transaction"});
      await sleep(100);
      continue;
    }
    const deltas = new Map();
    for (const b of (tx.meta.preTokenBalances||[])) if (b.mint===MINT && b.owner===holder.wallet) deltas.set(b.accountIndex,(deltas.get(b.accountIndex)||0n)-BigInt(b.uiTokenAmount?.amount||"0"));
    for (const b of (tx.meta.postTokenBalances||[])) if (b.mint===MINT && b.owner===holder.wallet) deltas.set(b.accountIndex,(deltas.get(b.accountIndex)||0n)+BigInt(b.uiTokenAmount?.amount||"0"));
    const delta=[...deltas.values()].reduce((a,b)=>a+b,0n);
    if (delta!==0n) {
      const movement={signature,slot:tx.slot,blockTime:tx.blockTime||null,punchDeltaRaw:delta.toString(),punchDeltaTokens:fmt(delta)};
      movements.push(movement);
      const item=bySignature.get(signature)||{signature,holders:[]};
      item.holders.push({wallet:holder.wallet,punchDeltaTokens:movement.punchDeltaTokens});
      bySignature.set(signature,item);
    }
    await sleep(100);
  }
  holders.push({
    wallet:holder.wallet,
    currentBalanceTokens:holder.currentBalanceTokens,
    stage106VerifiedBuys:holder.verifiedBuys,
    stage106VerifiedSells:holder.verifiedSells,
    stage106VerifiedBuyTokens:holder.verifiedBuyTokens,
    stage106VerifiedSellTokens:holder.verifiedSellTokens,
    signaturesFetched:signatures.length,
    newestSignature:signatures[0]?.signature||null,
    oldestSignature:signatures.at(-1)?.signature||null,
    oldestBlockTime:signatures.at(-1)?.blockTime||null,
    movements
  });
  await sleep(200);
}
const candidates=[...bySignature.values()];
const parsed=new Map();
for(let i=0;i<candidates.length;i+=100) {
  const batch=candidates.slice(i,i+100);
  console.log("Stage 115 Parsed Events batch",Math.floor(i/100)+1,"/",Math.ceil(candidates.length/100),"size",batch.length);
  const response=await parsedBatch(batch.map(x=>x.signature),Math.floor(i/100)+1);
  for(const item of response) if(item?.signature && item.parserStatus==="OK" && item.parsed) parsed.set(item.signature,item.parsed);
  await sleep(200);
}
let buyCount=0,sellCount=0,buyTokens=0,sellTokens=0,unresolved=0,unavailable=0,swapCount=0;
for(const holder of holders) {
  for(const movement of holder.movements) {
    if(movement.punchDeltaTokens===undefined) {
      if(movement.status==="transaction_unavailable") unavailable++;
      continue;
    }
    const tx=parsed.get(movement.signature);
    if(!tx) {
      movement.classification="unavailable_from_parsed_events";
      unavailable++;
      continue;
    }
    const transfers=(tx.tokenTransfers||[]).filter(t=>t.mint===MINT);
    const incoming=transfers.some(t=>t.toUserAccount===holder.wallet);
    const outgoing=transfers.some(t=>t.fromUserAccount===holder.wallet);
    const isSwap=String(tx.summary?.type||"").toLowerCase()==="swap";
    if(isSwap) swapCount++;
    if(isSwap && movement.punchDeltaTokens>0 && incoming && !outgoing) {
      movement.classification="buy"; buyCount++; buyTokens+=movement.punchDeltaTokens;
    } else if(isSwap && movement.punchDeltaTokens<0 && outgoing && !incoming) {
      movement.classification="sell"; sellCount++; sellTokens+=Math.abs(movement.punchDeltaTokens);
    } else {
      movement.classification="unresolved"; unresolved++;
    }
    movement.heliusType=tx.summary?.type||null;
    movement.protocol=tx.summary?.parsedData?.protocol||null;
    movement.description=tx.summary?.description||null;
    movement.punchTransferEvidence=transfers.map(t=>({fromUserAccount:t.fromUserAccount||null,toUserAccount:t.toUserAccount||null,rawTokenAmount:t.rawTokenAmount??null,decimals:t.decimals??null}));
  }
  holder.verifiedRecentBuys=holder.movements.filter(x=>x.classification==="buy").length;
  holder.verifiedRecentSells=holder.movements.filter(x=>x.classification==="sell").length;
  holder.verifiedRecentBuyTokens=holder.movements.filter(x=>x.classification==="buy").reduce((n,x)=>n+x.punchDeltaTokens,0);
  holder.verifiedRecentSellTokens=holder.movements.filter(x=>x.classification==="sell").reduce((n,x)=>n+Math.abs(x.punchDeltaTokens),0);
}
const summary={
  mint:MINT,generatedAt:new Date().toISOString(),holderOffset:OFFSET,holderLimit:targets.length,
  firstHolderNumber:OFFSET+1,lastHolderNumber:OFFSET+targets.length,signatureLimitPerHolder:SIGNATURE_LIMIT,
  holdersInspected:holders.length,signaturesFetched:holders.reduce((n,h)=>n+h.signaturesFetched,0),
  uniqueCandidateSignatures:candidates.length,parsedEventsReturned:parsed.size,heliusSwapMovements:swapCount,
  verifiedRecentBuys:buyCount,verifiedRecentSells:sellCount,verifiedRecentBuyTokens:buyTokens,verifiedRecentSellTokens:sellTokens,
  unresolvedMovements:unresolved,unavailableMovements:unavailable,
  method:"Recent wallet signatures and transaction token-balance deltas from Helius RPC, verified with Helius Parsed Events. Only Helius SWAP events with explicit PUNCH recipient/sender evidence are counted as buys/sells. Transfers and ambiguous movements remain unresolved.",
  warning:"This is a limited recent-history batch, not lifetime trading totals. Do not add to Stage 93 or Stage 108 without signature-level deduplication.",
  productionChanges:0
};
fs.writeFileSync("trade-attribution-stage115-batch-01.json",JSON.stringify({version:1,summary,holders},null,2));
fs.writeFileSync("trade-attribution-stage115-summary.json",JSON.stringify({summary,holders:holders.map(({movements,...h})=>h)},null,2));
console.log("STAGE 109 SUMMARY",JSON.stringify(summary,null,2));
