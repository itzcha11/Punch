import fs from "node:fs";

const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const DECIMALS = 6;
const HOLDERS_FILE = "input/stage105/trade-attribution-stage105-full-holder-snapshot.json";
const LEDGER_FILE = "input/stage93/trade-attribution-stage93-final-verified-ledger.json";
const holdersReport = JSON.parse(fs.readFileSync(HOLDERS_FILE, "utf8"));
const ledger = JSON.parse(fs.readFileSync(LEDGER_FILE, "utf8"));
if (holdersReport.mint !== MINT || ledger.mint !== MINT) throw new Error("Mint mismatch");
if (!Array.isArray(holdersReport.holders) || holdersReport.holders.length !== 1353) throw new Error("Stage 105 holder list incomplete");
if (!Array.isArray(ledger.trades) || ledger.trades.length !== 831) throw new Error("Stage 93 verified ledger incomplete");

const amountRaw = trade => {
  const value = trade.candidatePunchAmountRaw ?? trade.expectedAmountRaw ?? trade.expectedPunchDeltaRaw ?? trade.destinationDeltaRaw ?? trade.destinationAccountDeltaRaw ?? trade.punchDeltaRaw;
  if (value === undefined || value === null || !/^-?[0-9]+$/.test(String(value))) throw new Error("Invalid verified PUNCH amount: " + trade.signature);
  const parsed = BigInt(String(value));
  return parsed < 0n ? -parsed : parsed;
};

const stats = new Map();
for (const trade of ledger.trades) {
  if (!trade.signature || !trade.wallet || !["buy", "sell"].includes(trade.direction)) throw new Error("Malformed verified trade row");
  const raw = amountRaw(trade);
  const row = stats.get(trade.wallet) || { verifiedBuys: 0, verifiedSells: 0, buyRaw: 0n, sellRaw: 0n, signatures: [] };
  if (trade.direction === "buy") { row.verifiedBuys++; row.buyRaw += raw; }
  else { row.verifiedSells++; row.sellRaw += raw; }
  row.signatures.push(trade.signature);
  stats.set(trade.wallet, row);
}
const fmt = raw => Number(raw) / (10 ** DECIMALS);
const holders = holdersReport.holders.map(h => {
  const s = stats.get(h.wallet) || { verifiedBuys: 0, verifiedSells: 0, buyRaw: 0n, sellRaw: 0n, signatures: [] };
  return {
    wallet: h.wallet,
    currentBalanceTokens: h.balanceTokens,
    currentBalanceRaw: h.balanceRaw,
    tokenAccountCount: h.tokenAccountCount,
    verifiedBuys: s.verifiedBuys,
    verifiedSells: s.verifiedSells,
    verifiedBuyTokens: fmt(s.buyRaw),
    verifiedSellTokens: fmt(s.sellRaw),
    verifiedNetBoughtTokens: fmt(s.buyRaw - s.sellRaw),
    verifiedNetBoughtRaw: (s.buyRaw - s.sellRaw).toString(),
    verifiedTradeCount: s.verifiedBuys + s.verifiedSells,
    signatures: s.signatures
  };
}).sort((a,b) => BigInt(b.currentBalanceRaw) > BigInt(a.currentBalanceRaw) ? 1 : BigInt(b.currentBalanceRaw) < BigInt(a.currentBalanceRaw) ? -1 : 0);

const ledgerWallets = new Set(stats.keys());
const holderWallets = new Set(holders.map(h => h.wallet));
let totalBuyRaw = 0n, totalSellRaw = 0n, holderBuyRaw = 0n, holderSellRaw = 0n;
let totalBuys = 0, totalSells = 0, holderBuys = 0, holderSells = 0;
for (const t of ledger.trades) {
  const raw = amountRaw(t);
  if (t.direction === "buy") { totalBuys++; totalBuyRaw += raw; if (holderWallets.has(t.wallet)) { holderBuys++; holderBuyRaw += raw; } }
  else { totalSells++; totalSellRaw += raw; if (holderWallets.has(t.wallet)) { holderSells++; holderSellRaw += raw; } }
}
const holdersWithVerifiedTrades = holders.filter(h => h.verifiedTradeCount > 0);
const summary = {
  mint: MINT,
  generatedAt: new Date().toISOString(),
  currentPositiveBalanceHolders: holders.length,
  currentPUNCHBalanceAcrossHolders: holdersReport.summary.totalCurrentPUNCHAcrossAllReturnedTokenAccounts,
  holdersWithAtLeastOneVerifiedTrade: holdersWithVerifiedTrades.length,
  holdersWithNoVerifiedTradeYet: holders.length - holdersWithVerifiedTrades.length,
  verifiedLedgerTransactions: ledger.trades.length,
  verifiedBuys: totalBuys,
  verifiedSells: totalSells,
  verifiedBuyTokens: fmt(totalBuyRaw),
  verifiedSellTokens: fmt(totalSellRaw),
  verifiedNetBoughtTokens: fmt(totalBuyRaw - totalSellRaw),
  verifiedTradesAttributedToCurrentHolders: holderBuys + holderSells,
  verifiedBuysAttributedToCurrentHolders: holderBuys,
  verifiedSellsAttributedToCurrentHolders: holderSells,
  verifiedBuyTokensAttributedToCurrentHolders: fmt(holderBuyRaw),
  verifiedSellTokensAttributedToCurrentHolders: fmt(holderSellRaw),
  verifiedNetBoughtTokensAttributedToCurrentHolders: fmt(holderBuyRaw - holderSellRaw),
  verifiedTraderWalletsNotInCurrentHolderSnapshot: [...ledgerWallets].filter(w => !holderWallets.has(w)).length,
  caveat: "Current balances are a Helius snapshot at generatedAt. Buy/sell totals are only the 831 Stage 93 verified transactions, not complete lifetime wallet history. A holder's net verified buys need not equal its current balance because transfers, unverified trades, and activity outside the source dataset are not included. No production changes."
};
const report = {
  version: 1,
  mint: MINT,
  generatedAt: summary.generatedAt,
  scope: "Investigation-only join of the full Stage 105 current-holder snapshot to the Stage 93 verified trade ledger.",
  method: "Aggregated the 831 verified trades by actual wallet, then joined buy/sell counts and PUNCH amounts to each of the 1,353 current positive-balance owners. Unmatched holder trade fields are zero. No transactions are newly classified in this stage.",
  summary,
  holders,
  verifiedTradersNotCurrentHolders: [...ledgerWallets].filter(w => !holderWallets.has(w)).map(wallet => {
    const s = stats.get(wallet);
    return { wallet, verifiedBuys: s.verifiedBuys, verifiedSells: s.verifiedSells, verifiedBuyTokens: fmt(s.buyRaw), verifiedSellTokens: fmt(s.sellRaw), verifiedNetBoughtTokens: fmt(s.buyRaw - s.sellRaw), verifiedTradeCount: s.verifiedBuys + s.verifiedSells };
  })
};
fs.writeFileSync("trade-attribution-stage106-holder-trade-join.json", JSON.stringify(report, null, 2));
fs.writeFileSync("trade-attribution-stage106-summary.json", JSON.stringify({ summary, topHolders: holders.slice(0,100), topVerifiedNetBuyers: [...holders].sort((a,b)=>b.verifiedNetBoughtTokens-a.verifiedNetBoughtTokens).slice(0,100) }, null, 2));
console.log("STAGE 106 SUMMARY", JSON.stringify(summary, null, 2));
