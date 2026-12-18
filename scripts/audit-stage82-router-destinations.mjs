import fs from "node:fs";

const stage80 = JSON.parse(fs.readFileSync("input/stage80.json", "utf8"));
const stage81 = JSON.parse(fs.readFileSync("input/stage81.json", "utf8"));
const s80 = new Map(stage80.results.map(x => [x.signature, x]));
const PUNCH = "DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const DFLOW = "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH";

const layouts = {
  route: [[229,23,203,151,122,227,173,42], 4, 5],
  route_with_token_ledger: [[150,86,71,116,167,93,14,104], 4, 5],
  shared_accounts_route: [[193,32,155,51,65,214,156,129], 6, 8],
  shared_accounts_route_with_token_ledger: [[230,121,143,80,119,159,106,170], 6, 8],
  exact_out_route: [[208,51,239,151,123,43,237,92], 4, 6],
  shared_accounts_exact_out_route: [[176,209,105,168,154,125,69,62], 6, 8],
  route_v2: [[187,100,250,204,49,196,175,20], 7, 4],
  exact_out_route_v2: [[157,138,184,82,21,244,243,36], 7, 4],
  shared_accounts_route_v2: [[209,152,83,147,124,254,216,233], 5, 7],
  shared_accounts_exact_out_route_v2: [[53,96,229,202,216,187,250,24], 5, 7],
  route_with_attestation: [[160,117,44,52,220,77,81,64], 7, 4],
  shared_accounts_route_with_attestation: [[37,46,249,126,201,162,56,202], 5, 7]
};
const byDiscriminator = new Map(Object.entries(layouts).map(([name, [d, dest, mint]]) => [Buffer.from(d).toString("hex"), {name, dest, mint}]));

function decodeBase58(s) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const ch of s) n = n * 58n + BigInt(alphabet.indexOf(ch));
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  let body = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

const confirmed = [];
const routerCounts = {};
const errors = [];
for (const row of stage81.results) {
  if (row.error) { errors.push({signature: row.signature, error: row.error}); continue; }
  const evidence = s80.get(row.signature);
  if (!evidence || evidence.transactionError || !evidence.exactPunchAmount || BigInt(evidence.punchDeltaRaw || "0") <= 0n) continue;
  const atas = new Set(row.recipientTokenAccounts || []);
  for (const ix of row.touchedInstructions || []) {
    const ac = ix.accounts || [];
    let classification = null;
    if (ix.programId === JUPITER) {
      let disc;
      try { disc = decodeBase58(ix.data || "").subarray(0, 8).toString("hex"); } catch { continue; }
      const layout = byDiscriminator.get(disc);
      if (!layout || ac[layout.dest] == null || ac[layout.mint] !== PUNCH || !atas.has(ac[layout.dest])) continue;
      classification = {router: "Jupiter v6", instruction: layout.name, destinationTokenAccountIndex: layout.dest, destinationMintIndex: layout.mint, recipientWalletExplicit: ac.includes(row.wallet)};
    } else if (ix.programId === DFLOW) {
      // DFlow destination instruction layout: token/ATA/system/user authority,
      // destination token account, destination authority, destination mint.
      if (ac[4] == null || ac[5] !== row.wallet || ac[6] !== PUNCH || !atas.has(ac[4])) continue;
      classification = {router: "DFlow", instruction: "destination swap (IDL account layout)", destinationTokenAccountIndex: 4, destinationAuthorityIndex: 5, destinationMintIndex: 6, recipientWalletExplicit: true};
    }
    if (!classification) continue;
    const trade = {
      signature: row.signature, wallet: row.wallet, feePayer: evidence.feePayer,
      punchDeltaRaw: evidence.punchDeltaRaw, candidatePunchAmountRaw: evidence.candidatePunchAmountRaw,
      exactPunchAmount: evidence.exactPunchAmount, transferAuthority: evidence.transferAuthority,
      ...classification
    };
    confirmed.push(trade);
    routerCounts[classification.router] = (routerCounts[classification.router] || 0) + 1;
    break;
  }
}
const unique = new Map(confirmed.map(x => [x.signature, x]));
const trades = [...unique.values()];
const summary = {
  stage80Candidates: stage80.summary?.audited ?? stage80.results.length,
  stage81Inspected: stage81.summary?.inspected ?? stage81.results.filter(x => !x.error).length,
  highConfidenceAdditionalTrades: trades.length,
  byRouter: routerCounts,
  uniqueRecipientWallets: new Set(trades.map(x => x.wallet)).size,
  exactPUNCHAmountMatches: trades.filter(x => x.exactPunchAmount).length,
  positivePUNCHDeltas: trades.filter(x => BigInt(x.punchDeltaRaw) > 0n).length,
  allFeePayersDifferentFromRecipient: trades.every(x => x.feePayer !== x.wallet),
  productionChanges: 0
};
fs.writeFileSync("trade-attribution-stage82-router-destination-audit.json", JSON.stringify({
  version: 1, createdAt: new Date().toISOString(),
  scope: "Investigation only. No production holder, tier or reward changes.",
  method: "Match the candidate-owned PUNCH token account against documented Jupiter v6 or DFlow destination-token-account positions, require PUNCH as destination mint (Jupiter) / destination authority+mint layout (DFlow), and require successful transaction, positive PUNCH delta and exact Stage 80 candidate amount.",
  summary, trades, errors
}, null, 2));
console.log("Stage 82 summary", JSON.stringify(summary, null, 2));
