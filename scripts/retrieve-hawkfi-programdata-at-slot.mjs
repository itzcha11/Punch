import fs from "node:fs";
import { createHash } from "node:crypto";

const API_KEY = process.env.HELIUS_API_KEY;
if (!API_KEY) throw new Error("HELIUS_API_KEY is not configured");

const ACCOUNT = "BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr";
const SLOT = 480376763;
const RPC = `https://mainnet.helius-rpc.com/?api-key=${API_KEY}`;
const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

const response = await fetch(RPC, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: "hawkfi-programdata-historical",
    method: "getHistoricalAccountInfo",
    params: [ACCOUNT, { slot: SLOT }, { encoding: "base64", commitment: "finalized" }]
  }),
  signal: AbortSignal.timeout(60000)
});

if (!response.ok) throw new Error(`Helius HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
const payload = await response.json();
if (payload.error) throw new Error(`Helius RPC error: ${JSON.stringify(payload.error)}`);

const value = payload.result?.value ?? null;
const result = {
  queriedAccount: ACCOUNT,
  requestedSlot: SLOT,
  method: "getHistoricalAccountInfo",
  contextSlot: payload.result?.context?.slot ?? null,
  existsAtRequestedSlot: Boolean(value),
  account: null
};

if (value) {
  if (value.owner !== UPGRADEABLE_LOADER) {
    throw new Error(`Unexpected ProgramData owner: ${value.owner}`);
  }
  if (!Array.isArray(value.data) || value.data[1] !== "base64") {
    throw new Error("Expected base64 account data in historical response");
  }

  const raw = Buffer.from(value.data[0], "base64");
  if (raw.length < 13) throw new Error(`ProgramData account too short: ${raw.length} bytes`);

  const stateTag = raw.readUInt32LE(0);
  if (stateTag !== 3) throw new Error(`Expected UpgradeableLoaderState::ProgramData (3), got ${stateTag}`);

  const deploymentSlot = Number(raw.readBigUInt64LE(4));
  const authorityOption = raw[12];
  const executableOffset = authorityOption === 1 ? 45 : authorityOption === 0 ? 13 : -1;
  if (executableOffset < 0 || raw.length < executableOffset) {
    throw new Error(`Unexpected ProgramData authority option: ${authorityOption}`);
  }

  const executable = raw.subarray(executableOffset);
  result.account = {
    owner: value.owner,
    lamports: value.lamports,
    executable: value.executable,
    space: value.space ?? raw.length,
    lastUpdatedAt: value.lastUpdatedAt ?? null,
    programDataDeploymentSlot: deploymentSlot,
    upgradeAuthorityPresent: authorityOption === 1,
    rawAccountBytes: raw.length,
    executableBytes: executable.length,
    executableSha256: createHash("sha256").update(executable).digest("hex"),
    fullAccountDataBase64: value.data[0]
  };

  if (value.lastUpdatedAt?.slot > SLOT) {
    throw new Error(`Returned account write is after requested slot: ${value.lastUpdatedAt.slot}`);
  }
}

fs.writeFileSync("hawkfi-programdata-at-slot.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  queriedAccount: ACCOUNT,
  requestedSlot: SLOT,
  contextSlot: result.contextSlot,
  existsAtRequestedSlot: result.existsAtRequestedSlot,
  account: result.account ? {
    lastUpdatedAt: result.account.lastUpdatedAt,
    programDataDeploymentSlot: result.account.programDataDeploymentSlot,
    rawAccountBytes: result.account.rawAccountBytes,
    executableBytes: result.account.executableBytes,
    executableSha256: result.account.executableSha256
  } : null
}, null, 2));

// Re-push marker: execute the historical ProgramData retrieval workflow.
