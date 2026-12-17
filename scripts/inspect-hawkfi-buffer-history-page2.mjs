const API_KEY = process.env.HELIUS_API_KEY;
if (!API_KEY) throw new Error("HELIUS_API_KEY is not configured");

const BUFFER = "GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd";
// Verified oldest signature from the first finalized 1,000-result page.
const BEFORE = "2J81qZvJmpnbjpAyEiEXrD7qHiNp14AJ6UW5rKC13fCJxST1Q9HzYKhW4vGwg6zbpyy1iNaM3oJFj8G9Hb8ZmCpK";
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

const signatures = await rpc("getSignaturesForAddress", [
  BUFFER,
  { before: BEFORE, limit: 1000, commitment: "finalized" }
]);
const rows = signatures.map(x => ({
  signature: x.signature,
  slot: x.slot,
  err: x.err,
  memo: x.memo ?? null,
  confirmationStatus: x.confirmationStatus ?? null
}));
const result = {
  buffer: BUFFER,
  cursorBefore: BEFORE,
  signaturesReturned: rows.length,
  oldestReturnedSlot: rows.length ? rows[rows.length-1].slot : null,
  newestReturnedSlot: rows.length ? rows[0].slot : null,
  paginationMayBeRequired: rows.length === 1000,
  signatures: rows
};
await (await import("node:fs/promises")).writeFile("hawkfi-buffer-signatures-page2.json", JSON.stringify(result,null,2));
console.log(JSON.stringify({
  buffer: BUFFER,
  cursorBefore: BEFORE,
  signaturesReturned: result.signaturesReturned,
  oldestReturnedSlot: result.oldestReturnedSlot,
  newestReturnedSlot: result.newestReturnedSlot,
  paginationMayBeRequired: result.paginationMayBeRequired,
  oldestSignature: rows.length ? rows[rows.length-1].signature : null
},null,2));
