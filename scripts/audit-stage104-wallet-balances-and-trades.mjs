import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is missing");
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const DECIMALS = 6;
const DATASET = JSON.parse(fs.readFileSync("trade-attribution-row-level-dataset.json", "utf8"));
const LEDGER = JSON.parse(fs.readFileSync("input/stage93/trade-attribution-stage93-final-verified-ledger.json", "utf8"));
if (DATASET.mint !== MINT || DATASET.summary?.totalTransactions !== 12832 || DATASET.rows?.length !== 12832) throw new Error("Full 12,832 transaction dataset validation failed");
if (LEDGER.mint !== MINT || LEDGER.trades?.length !== 831 || LEDGER.summary?.confirmedUniqueTransactions !== 831) throw new Error("Stage 93 verified ledger validation failed");

const wallets = new Map();
function ensure(wallet) {
  if (!wallet) return null;
  if (!wallets.has(wallet)) wallets.set(wallet, { wallet, verifiedBuys: 0, verifiedSells: 0, boughtRaw: 0n, soldRaw: 0n, candidateTransactions: 0, signatures: new Set() });
  return wallets.get(wallet);
}
// Include every wallet that appeared as a candidate economic owner in the full dataset.
for (const row of DATASET.rows) {
  for (const p of [...(row.buyerParticipants || []), ...(row.sellerParticipants || [])]) {
    const w = ensure(p.wallet);
    if (w) w.candidateTransactions++;
  }
}
// Count only Stage 93 independently verified trades as confirmed bought/sold totals.
for (const trade of LEDGER.trades) {
  const w = ensure(trade.wallet);
  if (!w) throw new Error("Verified trade wallet missing");
  if (w.signatures.has(trade.signature)) throw new Error("Duplicate verified trade signature");
  w.signatures.add(trade.signature);
  const amount = BigInt(trade.candidatePunchAmountRaw || trade.expectedAmountRaw || trade.destinationAccountDeltaRaw || trade.destinationDeltaRaw || trade.punchDeltaRaw || "0");
  if (amount <= 0n) throw new Error("Verified trade amount missing or non-positive: " + trade.signature);
  if (trade.direction === "buy") {
    w.verifiedBuys++;
    w.boughtRaw += amount;
  } else if (trade.direction === "sell") {
    w.verifiedSells++;
    w.soldRaw += amount;
  } else throw new Error("Verified trade direction invalid: " + trade.signature);
}
const rpc = "https://mainnet.helius-rpc.com/?api-key=" + KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getBalance(wallet) {
  let last;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0", id: wallet, method: "getTokenAccountsByOwner",
          params: [wallet, { mint: MINT }, { encoding: "jsonParsed", commitment: "confirmed" }]
        }),
        signal: AbortSignal.timeout(25000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const body = await response.json();
      if (body.error) throw new Error(body.error.message || JSON.stringify(body.error));
      const accounts = body.result?.value;
      if (!Array.isArray(accounts)) throw new Error("Malformed token-account response");
      let total = 0n;
      const rows = accounts.map(account => {
        const info = account.account?.data?.parsed?.info;
        if (info?.mint !== MINT || info?.owner !== wallet) throw new Error("Token account owner/mint mismatch for " + wallet);
        const raw = BigInt(info.tokenAmount?.amount || "0");
        if (Number(info.tokenAmount?.decimals) !== DECIMALS) throw new Error("Unexpected token decimals");
        total += raw;
        return { tokenAccount: account.pubkey, amountRaw: raw.toString(), state: info.state || null };
      });
      return { wallet, currentBalanceRaw: total.toString(), tokenAccounts: rows, rpcStatus: "success" };
    } catch (error) {
      last = error;
      if (attempt < 6) await sleep(Math.min(800 * (2 ** attempt), 10000));
    }
  }
  return { wallet, rpcStatus: "failed", error: String(last?.message || last) };
}
const targets = [...wallets.keys()].sort();
const results = [];
for (let i = 0; i < targets.length; i += 4) {
  const batch = await Promise.all(targets.slice(i, i + 4).map(getBalance));
  results.push(...batch);
  console.log("Balance lookup", Math.min(i + 4, targets.length), "/", targets.length);
  if (batch.some(x => x.rpcStatus !== "success")) await sleep(1500);
}
const byWallet = new Map(results.map(x => [x.wallet, x]));
const fmt = raw => Number(raw) / (10 ** DECIMALS);
const outputWallets = [...wallets.values()].map(w => {
  const balance = byWallet.get(w.wallet);
  const netVerified = w.boughtRaw - w.soldRaw;
  const currentRaw = balance?.rpcStatus === "success" ? BigInt(balance.currentBalanceRaw) : null;
  return {
    wallet: w.wallet,
    currentBalanceTokens: currentRaw === null ? null : fmt(currentRaw),
    currentBalanceRaw: currentRaw === null ? null : currentRaw.toString(),
    verifiedBoughtTokens: fmt(w.boughtRaw),
    verifiedSoldTokens: fmt(w.soldRaw),
    verifiedNetBoughtTokens: fmt(netVerified),
    candidateTransactions: w.candidateTransactions,
    verifiedBuyTransactions: w.verifiedBuys,
    verifiedSellTransactions: w.verifiedSells,
    balanceLookup: balance?.rpcStatus || "missing",
    reconciliationDifferenceTokens: currentRaw === null ? null : fmt(currentRaw - netVerified),
    tokenAccounts: balance?.tokenAccounts || [],
    balanceError: balance?.error || null
  };
}).sort((a,b) => (b.currentBalanceTokens ?? -1) - (a.currentBalanceTokens ?? -1));
const successful = results.filter(x => x.rpcStatus === "success").length;
const totalBought = [...wallets.values()].reduce((n,w) => n + w.boughtRaw, 0n);
const totalSold = [...wallets.values()].reduce((n,w) => n + w.soldRaw, 0n);
const totalCurrent = results.filter(x => x.rpcStatus === "success").reduce((n,x) => n + BigInt(x.currentBalanceRaw), 0n);
const summary = {
  mint: MINT,
  sourceTransactions: DATASET.rows.length,
  walletsWithCandidateOwnershipEvidence: wallets.size,
  walletBalancesLookedUp: results.length,
  currentBalanceLookupsSucceeded: successful,
  currentBalanceLookupsFailed: results.length - successful,
  verifiedTradeTransactions: LEDGER.trades.length,
  verifiedBuyTransactions: LEDGER.summary.buys,
  verifiedSellTransactions: LEDGER.summary.sells,
  verifiedBoughtTokens: fmt(totalBought),
  verifiedSoldTokens: fmt(totalSold),
  verifiedNetBoughtTokens: fmt(totalBought - totalSold),
  sumCurrentBalancesAcrossSuccessfullyQueriedCandidateWallets: fmt(totalCurrent),
  warning: "Bought/sold totals include only Stage 93 verified trades. Current balances are fresh Helius snapshots. The difference is not automatically a trade: it can include unresolved buys/sells, transfers, wallet activity outside the 12,832-row dataset, or missing history.",
  productionChanges: 0
};
const report = {
  version: 1, mint: MINT, generatedAt: new Date().toISOString(),
  scope: "Investigation-only practical wallet report: current PUNCH balances queried from Helius for every candidate wallet in the 12,832-row dataset, plus cumulative bought/sold amounts from the 831 Stage 93 verified trades. No production changes.",
  method: "Current holdings are summed across every PUNCH token account owned by each candidate wallet using getTokenAccountsByOwner. Bought/sold totals include only the independently verified Stage 93 ledger; no unresolved candidate is promoted.",
  summary, wallets: outputWallets
};
fs.writeFileSync("trade-attribution-stage104-wallet-balances-and-trades.json", JSON.stringify(report, null, 2));
fs.writeFileSync("trade-attribution-stage104-summary.json", JSON.stringify({ summary, topHolders: outputWallets.slice(0, 50) }, null, 2));
console.log("STAGE 104 SUMMARY", JSON.stringify(summary, null, 2));
if (successful !== targets.length) throw new Error("One or more current wallet balance lookups failed; inspect artifact and retry failed wallets");
