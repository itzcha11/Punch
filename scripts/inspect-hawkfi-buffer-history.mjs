const API_KEY = process.env.HELIUS_API_KEY;
if (!API_KEY) throw new Error("HELIUS_API_KEY is not configured");

const BUFFER = "GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd";
const UPGRADE_SIGNATURE = "Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T";
const RPC = `https://mainnet.helius-rpc.com/?api-key=${API_KEY}`;

async function rpc(method, params) {
  const response = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: method, method, params }),
    signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0,300)}`);
  const payload = await response.json();
  if (payload.error) throw new Error(`Helius RPC ${method}: ${JSON.stringify({code:payload.error.code,message:payload.error.message})}`);
  return payload.result;
}

const signatures = await rpc("getSignaturesForAddress", [BUFFER, { limit: 1000, commitment: "finalized" }]);
const rows = signatures.map(x => ({
  signature: x.signature,
  slot: x.slot,
  err: x.err,
  memo: x.memo ?? null,
  confirmationStatus: x.confirmationStatus ?? null
}));

const upgrade = rows.find(x => x.signature === UPGRADE_SIGNATURE);
const result = {
  buffer: BUFFER,
  upgradeSignatureFound: Boolean(upgrade),
  upgradeTransaction: upgrade ?? null,
  signaturesReturned: rows.length,
  oldestReturnedSlot: rows.length ? rows[rows.length-1].slot : null,
  newestReturnedSlot: rows.length ? rows[0].slot : null,
  paginationMayBeRequired: rows.length === 1000,
  signatures: rows
};

await (await import("node:fs/promises")).writeFile("hawkfi-buffer-signatures.json", JSON.stringify(result,null,2));
console.log(JSON.stringify({
  buffer: BUFFER,
  signaturesReturned: result.signaturesReturned,
  upgradeSignatureFound: result.upgradeSignatureFound,
  upgradeTransaction: result.upgradeTransaction,
  oldestReturnedSlot: result.oldestReturnedSlot,
  newestReturnedSlot: result.newestReturnedSlot,
  paginationMayBeRequired: result.paginationMayBeRequired
},null,2));

// Trigger a single read-only buffer-history inspection.
