const MINT = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const LAUNCH = Math.floor(Date.parse("2026-12-11T09:29:00Z") / 1000);
const KEY = process.env.HELIUS_API_KEY;

if (!KEY) throw new Error("HELIUS_API_KEY is not configured");

const wallets = [
  { label: "E8uYJi...ZoSd", address: "E8uYJiCPw3JTLNMhvcgxsFRRwY4xzuSAA362fsZ9ZoSd" },
  { label: "D4Dkgr...M9R", address: "D4DkgrQWS1VUR3zLTVru29jci9a7athR3MuVQRmQfM9R" },
  { label: "BpzfJ3...Vns", address: "BpzfJ3r2agNs1gKmfLJnBsXbHycmwdJzQbFGuSjP7Vns" }
];

const endpoint = `https://mainnet.helius-rpc.com/v1/parsed-events/scan?api-key=${KEY}`;

function tokenBalances(tx, side) {
  const rows = tx.rawTransaction?.meta?.[side + "TokenBalances"] || [];
  return rows
    .filter(row => row.mint === MINT)
    .map(row => ({
      owner: row.owner || null,
      accountIndex: row.accountIndex,
      amount: row.uiTokenAmount?.amount || null,
      decimals: row.uiTokenAmount?.decimals ?? null
    }));
}

function instructionSummary(items = []) {
  return items.map(ix => ({
    programName: ix.programName || null,
    instructionName: ix.instructionName || null,
    decodedAccounts: (ix.decoded?.accounts || []).map(account => ({
      name: account.name || null,
      pubkey: account.pubkey || null,
      isSigner: account.isSigner ?? null
    })),
    innerInstructions: instructionSummary(ix.innerInstructions || [])
  }));
}

for (const wallet of wallets) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      address: wallet.address,
      match: { mints: [{ mint: MINT }] },
      tokenAccounts: "balanceChanged",
      sortOrder: "desc",
      status: "succeeded",
      commitment: "finalized",
      returnShape: "transactions",
      rawTransaction: "json",
      time: { gte: LAUNCH },
      limit: 100,
      budget: { maxScannedTransactions: 10000 }
    }),
    signal: AbortSignal.timeout(60000)
  });

  if (!response.ok) {
    throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }

  const payload = await response.json();
  const transactions = Array.isArray(payload.data) ? payload.data : [];
  const selected = transactions.slice(0, 12).map(tx => ({
    signature: tx.signature,
    timestamp: tx.timestamp || tx.blockTime || null,
    feePayer: tx.feePayer || tx.rawTransaction?.transaction?.message?.accountKeys?.[0]?.pubkey || null,
    summary: tx.summary || null,
    parsedData: tx.summary?.parsedData || null,
    preTokenBalances: tokenBalances(tx, "pre"),
    postTokenBalances: tokenBalances(tx, "post"),
    tokenTransfers: (tx.tokenTransfers || [])
      .filter(t => t.mint === MINT)
      .map(t => ({
        fromUserAccount: t.fromUserAccount || null,
        toUserAccount: t.toUserAccount || null,
        tokenAmount: t.tokenAmount ?? null
      })),
    instructions: instructionSummary(tx.instructions || [])
  }));

  console.log(JSON.stringify({
    wallet: wallet.label,
    returned: transactions.length,
    scan: payload.scan || null,
    nextPageAvailable: Boolean(payload.paginationToken),
    transactions: selected
  }, null, 2));
}
