import fs from "node:fs";

const stage80 = JSON.parse(fs.readFileSync("input/stage80.json", "utf8"));
const stage81 = JSON.parse(fs.readFileSync("input/stage81.json", "utf8"));
const stage82 = JSON.parse(fs.readFileSync("input/stage82.json", "utf8"));
const s80 = new Map(stage80.results.map(x => [x.signature, x]));
const known82 = new Set(stage82.trades.map(x => x.signature));
const PUNCH = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const OKX_PROGRAM = "proVF4pMXVaYqmy4NjniPh4pqKNfMmsihgd4wdkCX3u";
const PUMPSWAP_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const OKX_SWAP_TOB = "aa2955b184501f35";
const PUMPSWAP_BUY_EXACT_QUOTE_IN = "c62e1552b4d9e870";

function decodeBase58(s) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const ch of s) n = n * 58n + BigInt(alphabet.indexOf(ch));
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

const additions = [];
const excludedKnown82 = [];
for (const row of stage81.results) {
  if (row.error) continue;
  const ev = s80.get(row.signature);
  if (!ev || ev.transactionError || !ev.exactPunchAmount || BigInt(ev.punchDeltaRaw || "0") <= 0n) continue;
  const atas = new Set(row.recipientTokenAccounts || []);
  for (const ix of row.touchedInstructions || []) {
    const ac = ix.accounts || [];
    let b;
    try { b = decodeBase58(ix.data || ""); } catch { continue; }
    const disc = b.subarray(0, 8).toString("hex");
    let match = null;

    if (ix.programId === OKX_PROGRAM && disc === OKX_SWAP_TOB &&
        ac[2] && atas.has(ac[2]) && ac[4] === PUNCH) {
      match = {
        router: "OKX / OnChain Labs DEX v2",
        instruction: "SwapTob",
        destinationTokenAccount: ac[2],
        destinationTokenAccountIndex: 2,
        destinationMint: ac[4],
        destinationMintIndex: 4
      };
    }

    if (ix.programId === PUMPSWAP_PROGRAM && disc === PUMPSWAP_BUY_EXACT_QUOTE_IN &&
        ac[5] && atas.has(ac[5]) && ac[3] === PUNCH) {
      match = {
        router: "PumpSwap",
        instruction: "BuyExactQuoteIn",
        destinationTokenAccount: ac[5],
        destinationTokenAccountIndex: 5,
        destinationMint: ac[3],
        destinationMintIndex: 3,
        userAccount: ac[1],
        userAccountIndex: 1
      };
    }

    if (!match) continue;
    const trade = {
      signature: row.signature,
      wallet: row.wallet,
      feePayer: ev.feePayer,
      punchDeltaRaw: ev.punchDeltaRaw,
      candidatePunchAmountRaw: ev.candidatePunchAmountRaw,
      exactPunchAmount: ev.exactPunchAmount,
      transferAuthority: ev.transferAuthority,
      ...match
    };
    if (known82.has(row.signature)) excludedKnown82.push(trade);
    else additions.push(trade);
    break;
  }
}
const unique = new Map(additions.map(x => [x.signature, x]));
const trades = [...unique.values()];
const total = new Set([...known82, ...trades.map(x => x.signature)]);
const summary = {
  stage80Candidates: stage80.summary?.audited ?? stage80.results.length,
  stage81Inspected: stage81.summary?.inspected ?? stage81.results.filter(x => !x.error).length,
  priorStage82Confirmed: known82.size,
  additionalConfirmedTrades: trades.length,
  byRouter: trades.reduce((a,x)=>(a[x.router]=(a[x.router]||0)+1,a),{}),
  cumulativeHighConfidenceTransactions: total.size + 22,
  uniqueRecipientWalletsInNewTrades: new Set(trades.map(x=>x.wallet)).size,
  exactPUNCHAmountMatches: trades.filter(x=>x.exactPunchAmount).length,
  positivePUNCHDeltas: trades.filter(x=>BigInt(x.punchDeltaRaw)>0n).length,
  allFeePayersDifferentFromRecipient: trades.every(x=>x.feePayer!==x.wallet),
  overlapWithStage82: excludedKnown82.length,
  productionChanges: 0
};
fs.writeFileSync("trade-attribution-stage83-router-destination-audit.json", JSON.stringify({
  version:1, createdAt:new Date().toISOString(),
  scope:"Investigation only. No production holder, tier or reward changes.",
  method:"Require successful Stage 80 evidence, positive PUNCH delta and exact candidate amount; then match candidate-owned PUNCH token account and PUNCH mint against published instruction account layouts and exact instruction discriminators: OnChain Labs DEX v2 SwapTob and PumpSwap BuyExactQuoteIn.",
  summary, trades, errors: []
},null,2));
console.log("Stage 83 summary",JSON.stringify(summary,null,2));
