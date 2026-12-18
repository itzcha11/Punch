import fs from "node:fs";

const KEY = process.env.HELIUS_API_KEY;
if (!KEY) throw new Error("HELIUS_API_KEY is missing");
const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const DECIMALS = 6;
const INPUT = "input/stage104/trade-attribution-stage104-wallet-balances-and-trades.json";
const prior = JSON.parse(fs.readFileSync(INPUT, "utf8"));
if (prior.mint !== MINT || prior.summary?.walletBalancesLookedUp !== 426 ||
    prior.summary?.currentBalanceLookupsSucceeded !== 426) {
  throw new Error("Stage 104 input missing or does not contain 426 successful wallet balance lookups");
}
const priorWallets = new Map(prior.wallets.map(w => [w.wallet, w]));
if (priorWallets.size !== 426) throw new Error("Stage 104 wallet list is incomplete");

const rpc = "https://mainnet.helius-rpc.com/?api-key=" + KEY;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function getPage(page) {
  let last;
  for (let attempt = 0; attempt < 7; attempt++) {
    try {
      const response = await fetch(rpc, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "punch-stage105-page-" + page,
          method: "getTokenAccounts",
          params: { mint: MINT, page, limit: 1000, options: { showZeroBalance: false } }
        }),
        signal: AbortSignal.timeout(30000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const body = await response.json();
      if (body.error) throw new Error(body.error.message || JSON.stringify(body.error));
      const rows = body.result?.token_accounts;
      if (!Array.isArray(rows)) throw new Error("Malformed getTokenAccounts response on page " + page);
      return rows;
    } catch (error) {
      last = error;
      if (attempt < 6) await sleep(Math.min(1000 * (2 ** attempt), 15000));
    }
  }
  throw new Error("Helius getTokenAccounts page " + page + " failed: " + String(last?.message || last));
}

const accounts = new Map();
const ownerRaw = new Map();
const ownerAccountCounts = new Map();
let page = 1;
while (true) {
  if (page > 10000) throw new Error("Safety stop: exceeded 10,000 Helius pages");
  const rows = await getPage(page);
  console.log("Fetched Helius token-account page", page, "accounts", rows.length);
  if (rows.length === 0) break;
  for (const row of rows) {
    if (row.mint !== MINT) throw new Error("Unexpected mint in Helius result");
    if (!row.address || !row.owner || row.amount === undefined || row.amount === null) {
      throw new Error("Token account missing address, owner, or amount");
    }
    const address = String(row.address);
    const rawText = String(row.amount);
    if (!/^\d+$/.test(rawText)) throw new Error("Invalid raw token amount for account " + address);
    if (accounts.has(address)) throw new Error("Duplicate token account across Helius pages: " + address);
    const raw = BigInt(rawText);
    accounts.set(address, { address, owner: row.owner, amountRaw: rawText, frozen: Boolean(row.frozen) });
    ownerRaw.set(row.owner, (ownerRaw.get(row.owner) || 0n) + raw);
    ownerAccountCounts.set(row.owner, (ownerAccountCounts.get(row.owner) || 0) + 1);
  }
  page++;
  await sleep(150);
}

const fmt = raw => Number(raw) / (10 ** DECIMALS);
const holders = [...ownerRaw.entries()]
  .filter(([, raw]) => raw > 0n)
  .map(([wallet, raw]) => ({
    wallet,
    balanceRaw: raw.toString(),
    balanceTokens: fmt(raw),
    tokenAccountCount: ownerAccountCounts.get(wallet) || 0,
    candidateInStage104: priorWallets.has(wallet),
    stage104BalanceTokens: priorWallets.get(wallet)?.currentBalanceTokens ?? null
  }))
  .sort((a,b) => BigInt(b.balanceRaw) > BigInt(a.balanceRaw) ? 1 : BigInt(b.balanceRaw) < BigInt(a.balanceRaw) ? -1 : 0);

const totalRaw = [...ownerRaw.values()].reduce((sum, raw) => sum + raw, 0n);
const matched = holders.filter(h => h.candidateInStage104);
const stage104Sum = matched.reduce((sum,h) => sum + BigInt(h.balanceRaw), 0n);
const stage104Reported = BigInt(Math.round(prior.summary.sumCurrentBalancesAcrossSuccessfullyQueriedCandidateWallets * (10 ** DECIMALS)));
const candidateOwnerCount = holders.filter(h => h.candidateInStage104).length;
const summary = {
  mint: MINT,
  decimals: DECIMALS,
  heliusTokenAccountPagesFetched: page,
  tokenAccountsReturned: accounts.size,
  positiveBalanceOwners: holders.length,
  totalCurrentPUNCHAcrossAllReturnedTokenAccounts: fmt(totalRaw),
  totalCurrentPUNCHRaw: totalRaw.toString(),
  stage104CandidateWallets: priorWallets.size,
  stage104CandidateWalletsFoundAmongCurrentHolders: candidateOwnerCount,
  stage104CandidateWalletsWithZeroOrAbsentCurrentBalance: priorWallets.size - candidateOwnerCount,
  currentPUNCHHeldByStage104CandidateWallets: fmt(stage104Sum),
  stage104PreviouslyReportedCandidateWalletBalances: fmt(stage104Reported),
  stage104VsStage105CandidateBalanceDifference: fmt(stage104Sum - stage104Reported),
  nonCandidateHolders: holders.length - candidateOwnerCount,
  top20SharePercent: Number((Number(holders.slice(0,20).reduce((n,h)=>n+BigInt(h.balanceRaw),0n)) / Number(totalRaw) * 100).toFixed(4)),
  caveat: "This is the complete set returned by Helius getTokenAccounts for the mint at query time, aggregated by token-account owner. Token accounts are not the same as economic entities; exchange, pool, vault, and program-controlled owners are not reclassified here.",
  productionChanges: 0
};
const report = {
  version: 1,
  mint: MINT,
  generatedAt: new Date().toISOString(),
  scope: "Investigation-only full current PUNCH holder snapshot. All Helius token accounts for the mint are paginated and aggregated by owner, then compared with the 426 Stage 104 candidate wallets. No production changes.",
  method: "Helius getTokenAccounts filtered by mint, limit 1,000 per page, continued until the final short/empty page. Raw integer amounts are summed with BigInt and aggregated by owner so multiple token accounts belonging to one wallet are counted once.",
  summary,
  topHolders: holders.slice(0,100),
  holders
};
fs.writeFileSync("trade-attribution-stage105-full-holder-snapshot.json", JSON.stringify(report, null, 2));
fs.writeFileSync("trade-attribution-stage105-summary.json", JSON.stringify({ summary, topHolders: holders.slice(0,100) }, null, 2));
console.log("STAGE 105 SUMMARY", JSON.stringify(summary, null, 2));
