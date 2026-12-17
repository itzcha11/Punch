import fs from "node:fs";
const INPUT="input/trade-attribution-stage77-ed25519-full-candidate-validation.json";
const OUTPUT="trade-attribution-stage78-validated-trade-ledger.json";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const source=JSON.parse(fs.readFileSync(INPUT,"utf8"));
if(source.mint!==MINT||source.summary?.candidates!==831)throw new Error("Unexpected Stage 77 source");
const trades=source.results.filter(x=>x.status==="strong_trade_match");
for(const t of trades){
 if(!t.validEd25519WalletSignature||!t.signedSpendMatches||!t.signedMintMatches||!t.punchDirectionMatches||!t.flashRouterPresent||t.transactionError!==null)throw new Error("Strong-match evidence incomplete: "+t.signature);
}
const wallets=new Map();let buys=0,sells=0,bought=0n,sold=0n;
for(const t of trades){
 const amount=BigInt(t.punchDeltaRaw);const w=wallets.get(t.wallet)||{wallet:t.wallet,buys:0,sells:0,boughtRaw:0n,soldRaw:0n,signatures:[]};
 if(t.expectedDirection==="buy"){if(amount<=0n)throw new Error("Buy has non-positive PUNCH delta");buys++;bought+=amount;w.buys++;w.boughtRaw+=amount;}
 else if(t.expectedDirection==="sell"){if(amount>=0n)throw new Error("Sell has non-negative PUNCH delta");sells++;sold-=amount;w.sells++;w.soldRaw-=amount;}
 else throw new Error("Unknown direction");
 w.signatures.push(t.signature);wallets.set(t.wallet,w);
}
const fmt=n=>Number(n)/1e6;
const ranked=[...wallets.values()].map(w=>({wallet:w.wallet,buys:w.buys,sells:w.sells,boughtTokens:fmt(w.boughtRaw),soldTokens:fmt(w.soldRaw),netTokens:fmt(w.boughtRaw-w.soldRaw),signatures:w.signatures})).sort((a,b)=>(b.boughtTokens+b.soldTokens)-(a.boughtTokens+a.soldTokens));
const output={version:1,mint:MINT,generatedAt:new Date().toISOString(),scope:"Independently validated investigation ledger only. Not merged into production holder balances, tiers or rewards.",method:"Only Stage 77 strong_trade_match rows are included. Each must have a successful transaction, candidate-wallet Ed25519 authorization, FLaSHx router instruction, exact signed-input balance decrease, and exact PUNCH balance delta matching candidate direction and amount.",source:{candidateTransactions:source.summary.candidates,sourceStrongMatches:trades.length,sourceRpcErrors:source.summary.rpcErrors},summary:{confirmedTransactions:trades.length,buys,sells,buyTokens:fmt(bought),sellTokens:fmt(sold),netTokens:fmt(bought-sold),wallets:ranked.length,unverifiedCandidates:source.summary.candidates-trades.length,productionChanges:0},wallets:ranked,trades};
if(trades.length!==22||buys!==12||sells!==10||ranked.length!==13)throw new Error("Validated ledger totals changed; review before publishing");
fs.writeFileSync(OUTPUT,JSON.stringify(output));
console.log(JSON.stringify({output:OUTPUT,...output.summary},null,2));
