import fs from "node:fs";
import { createHash } from "node:crypto";

const API_KEY = process.env.ALCHEMY_API_KEY;
if (!API_KEY) throw new Error("ALCHEMY_API_KEY is not configured");

const ACCOUNT = "BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr";
const SLOT = 480376763;
const RPC = `https://solana-mainnet.g.alchemy.com/v2/${API_KEY}`;
const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

const response = await fetch(RPC, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: "hawkfi-programdata-alchemy-historical",
    method: "getAccountInfo",
    params: [ACCOUNT, { encoding: "base64", commitment: "finalized", slot: SLOT }]
  }),
  signal: AbortSignal.timeout(60000)
});

if (!response.ok) {
  const body = (await response.text()).slice(0, 500);
  throw new Error(`Alchemy HTTP ${response.status}: ${body}`);
}
const payload = await response.json();
if (payload.error) {
  const safeError = { code: payload.error.code, message: payload.error.message };
  throw new Error(`Alchemy RPC error: ${JSON.stringify(safeError)}`);
}

const value = payload.result?.value ?? null;
if (!value) throw new Error("ProgramData account was not returned at the requested historical slot");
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
if (deploymentSlot > SLOT) {
  throw new Error(`ProgramData deployment slot ${deploymentSlot} is after target slot ${SLOT}`);
}
const authorityOption = raw[12];
const executableOffset = authorityOption === 1 ? 45 : authorityOption === 0 ? 13 : -1;
if (executableOffset < 0 || raw.length <= executableOffset) {
  throw new Error(`Unexpected ProgramData authority option or empty executable: ${authorityOption}`);
}
const executable = raw.subarray(executableOffset);
const elfValid = executable.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
if (!elfValid) throw new Error("Extracted executable does not begin with ELF magic");

const result = {
  provider: "Alchemy Solana Account Archive",
  queriedAccount: ACCOUNT,
  requestedSlot: SLOT,
  responseContextSlot: payload.result?.context?.slot ?? null,
  owner: value.owner,
  lamports: value.lamports,
  accountSpace: value.space ?? raw.length,
  programDataDeploymentSlot: deploymentSlot,
  upgradeAuthorityPresent: authorityOption === 1,
  rawAccountBytes: raw.length,
  executableOffset,
  executableBytes: executable.length,
  executableSha256: createHash("sha256").update(executable).digest("hex"),
  elfMagicValid: elfValid,
  fullAccountDataBase64: value.data[0]
};

fs.writeFileSync("hawkfi-alchemy-programdata-slot-480376763.json", JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  provider: result.provider,
  queriedAccount: ACCOUNT,
  requestedSlot: SLOT,
  responseContextSlot: result.responseContextSlot,
  programDataDeploymentSlot: deploymentSlot,
  rawAccountBytes: raw.length,
  executableBytes: executable.length,
  executableSha256: result.executableSha256,
  elfMagicValid: elfValid
}, null, 2));

// Trigger the isolated Alchemy historical ProgramData probe.
