# Stage 3 – Step 15: FireWatch historical binary endpoint probe prepared

## Scope

Identified a public FireWatch program-version byte endpoint for the HawkFi upgrade at slot `475826552`. Added a narrowly scoped retrieval script and GitHub Actions workflow to test whether it returns the complete executable. The endpoint has not yet been successfully downloaded or validated.

## 1. Exact target

- Program: `FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P`
- Upgrade signature: `Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T`
- Upgrade slot: `475826552`
- Buffer account: `GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd`
- Target transaction slot: `480376763`

The FireWatch version comparison page exposes an "After bytes" action. Its endpoint is:

`https://watch.ferno.ag/api/backend/api/programs/FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P/versions/Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P/bytes?side=after`

The web viewer could identify the endpoint but could not retrieve its binary response. The endpoint is therefore a promising lead, not yet a verified source of complete bytes.

## 2. Retrieval script

Added `scripts/retrieve-hawkfi-firewatch-program-bytes.mjs`.

It:
- requests the exact FireWatch "after" byte endpoint;
- records HTTP status and content type;
- checks for ELF magic bytes (`7f 45 4c 46`);
- computes SHA-256 only for a response that passes the ELF check;
- saves the binary and diagnostic JSON as workflow artifacts;
- saves a short response preview and fails if the endpoint returns an error or non-ELF payload.

No Helius key or other secret is required.

## 3. Workflow and execution

Added `.github/workflows/retrieve-hawkfi-firewatch-program-bytes.yml`.

- Workflow name: `Retrieve HawkFi historical binary from FireWatch`
- Artifact: `hawkfi-firewatch-slot-475826552`
- Branch: `investigate/full-unresolved-attribution`

The script and workflow are committed, but GitHub's workflow-run lookup showed no run for the workflow commit at the time of this report. Therefore no download, ELF validation, byte length or SHA-256 is claimed.

Manual execution:
1. Open https://github.com/itzcha11/Punch/actions/workflows/retrieve-hawkfi-firewatch-program-bytes.yml
2. Select branch `investigate/full-unresolved-attribution`.
3. Click **Run workflow**.
4. After completion, inspect artifact `hawkfi-firewatch-slot-475826552`.

## 4. Validation required before use

A successful HTTP response alone is insufficient. Verify:
- the output begins with ELF magic;
- the complete response is saved as a binary artifact;
- byte length is plausible and consistent with FireWatch's observed extent (1,924,096 bytes is an observed extent, not a confirmed complete length);
- SHA-256 is calculated over the exact binary bytes;
- ideally compare the hash or bytes with an independent source.

The recovered version should be the version deployed at slot `475826552`, which should be active for the target transaction at slot `480376763`, subject to confirming no intervening upgrade.

## 5. Current conclusion

The direct FireWatch byte endpoint is now a testable alternative to Helius historical-account access. Recovery remains pending until the workflow executes and the artifact is inspected.

## Sources

- FireWatch upgrade event and raw metadata: https://watch.ferno.ag/events/Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- FireWatch version comparison / byte endpoint: https://watch.ferno.ag/programs/FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P/versions/Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P/compare
- Solana program deployment documentation: https://solana.com/developers/docs/programs/deploying

## Safety record

Only investigation script, workflow and documentation were added. No production attribution logic, wallet labels, or production data changed.
