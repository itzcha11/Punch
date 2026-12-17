# Stage 3 – Step 13: Historical ProgramData retrieval prepared; execution pending

## Scope

Prepared a one-account, one-slot Helius Historical Accounts API retrieval for HawkFi's ProgramData account. The request is deliberately limited to the historical state needed for the transaction under investigation.

## 1. Correct historical API and coverage

Helius documents the beta method `getHistoricalAccountInfo`, which accepts:
- account address,
- query `{ "slot": 480376763 }`,
- config `{ "encoding": "base64", "commitment": "finalized" }`.

The published coverage starts at slot `444959999`, so the requested slot `480376763` is within the documented coverage range. The method is available on Helius Business plans and above. The existing repository workflow already references the GitHub Actions secret `HELIUS_API_KEY`; the new retrieval workflow reuses that secret without exposing it.

## 2. Retrieval script and workflow added

- Script: `scripts/retrieve-hawkfi-programdata-at-slot.mjs`
- Workflow: `.github/workflows/retrieve-hawkfi-programdata-at-slot.yml`
- Artifact name: `hawkfi-programdata-slot-480376763`

The script requests only ProgramData account `BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr` at slot `480376763`. It validates the upgradeable-loader owner and ProgramData state tag, parses the embedded deployment slot, identifies the executable-byte offset, and calculates SHA-256 over the executable bytes. It preserves the raw base64 account data and metadata in the workflow artifact for independent rechecking.

It also checks that the account's `lastUpdatedAt.slot` is not later than the requested historical slot.

## 3. Execution status

The script and workflow are committed, but this environment's connected GitHub integration exposes repository writes and workflow-run reads, not the Actions `workflow_dispatch` operation. The push-triggered run did not appear in the available workflow-run lookup after the trigger commit.

Therefore, **the historical account query has not yet executed** and no deployment slot or executable hash is claimed in this report.

The workflow is enabled and can be launched manually from GitHub Actions:
`Retrieve historical HawkFi ProgramData` → `Run workflow` → branch `investigate/full-unresolved-attribution`.

## 4. Expected evidence after execution

The artifact should report:
- request slot and returned archive context slot,
- whether ProgramData existed at the requested slot,
- ProgramData `lastUpdatedAt`,
- embedded ProgramData deployment slot,
- executable byte length,
- SHA-256 of executable bytes.

Only after reviewing that artifact should the investigation proceed to the historical executable and the `JupiterDynamicCpiExactSourceProfitShare` handler. Do not substitute the current binary or assume the latest upgrade was active at the transaction slot.

## Sources

- Helius SDK historical API and coverage: https://github.com/helius-labs/helius-sdk/blob/main/CHANGELOG.md
- Helius historical account request and response types: https://github.com/helius-labs/helius-sdk/blob/main/src/types/types.ts
- Helius historical accounts documentation: https://www.helius.dev/docs/rpc/gethistoricalaccountinfo

## Safety record

Only investigation script, workflow, and documentation were added. No production attribution logic, wallet labels, or production data changed. The API key is read from the existing GitHub Actions secret and is not printed or written to the artifact.
