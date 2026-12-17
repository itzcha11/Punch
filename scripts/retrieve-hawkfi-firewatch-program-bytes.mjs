import fs from "node:fs";
import { createHash } from "node:crypto";

const PROGRAM = "FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P";
const VERSION = "Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T:2.0:program_upgraded:FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P";
const endpoint = `https://watch.ferno.ag/api/backend/api/programs/${PROGRAM}/versions/${encodeURIComponent(VERSION)}/bytes?side=after`;

const response = await fetch(endpoint, {
  headers: { accept: "application/octet-stream, application/json;q=0.9, */*;q=0.8" },
  signal: AbortSignal.timeout(90000)
});

const contentType = response.headers.get("content-type") ?? "";
const bytes = Buffer.from(await response.arrayBuffer());

const report = {
  source: "FireWatch public program-version bytes endpoint",
  program: PROGRAM,
  upgradeSignature: "Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T",
  upgradeSlot: 475826552,
  targetTransactionSlot: 480376763,
  side: "after",
  endpoint,
  httpStatus: response.status,
  contentType,
  responseBytes: bytes.length,
  elfMagic: bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])),
  sha256: createHash("sha256").update(bytes).digest("hex")
};

if (!response.ok) {
  report.errorPreview = bytes.toString("utf8").slice(0, 1000);
  fs.writeFileSync("hawkfi-firewatch-download-diagnostic.json", JSON.stringify(report, null, 2));
  throw new Error(`FireWatch returned HTTP ${response.status}; diagnostic saved`);
}

if (!report.elfMagic) {
  report.errorPreview = bytes.toString("utf8").slice(0, 1500);
  fs.writeFileSync("hawkfi-firewatch-download-diagnostic.json", JSON.stringify(report, null, 2));
  throw new Error(`Response is not an ELF binary (content-type: ${contentType}, bytes: ${bytes.length}); diagnostic saved`);
}

fs.writeFileSync("hawkfi-program-slot-475826552.so", bytes);
fs.writeFileSync("hawkfi-firewatch-download-diagnostic.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
