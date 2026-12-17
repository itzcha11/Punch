# Stage 17 – Independent historical ProgramData retrieval route

## Objective

Identify a viable independent source for the HawkFi executable deployed at the target transaction slot, after the Helius historical-account request was rejected by the account's plan and FireWatch's byte endpoint returned 404.

Target:
- HawkFi program: `FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P`
- ProgramData: `BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr`
- Target transaction slot: `480376763`
- Relevant upgrade slot: `475826552`

## Finding: Alchemy Solana Account Archive

Alchemy documents a historical-account extension to standard Solana `getAccountInfo`. Its `slot` parameter returns the account state as of the specified finalized slot (the latest write at or before that slot). It also documents `lastUpdateBeforeSlot` and `firstUpdateAfterSlot` for traversing account update history.

Documentation:
https://www.alchemy.com/docs/solana/account-archive

The documented request shape is standard JSON-RPC `getAccountInfo`, with the target account address and a config object containing `encoding: "base64"` and `slot: 480376763`.

This is a promising independent route to retrieve the ProgramData account exactly as it existed at the target transaction slot, subject to account coverage, plan access, and endpoint availability.

## Important distinction

The preferred query is the ProgramData account, not merely the upgrade buffer.

Solana's upgradeable loader stores the deployed executable bytes in ProgramData. During an upgrade, the loader copies bytes from the buffer into ProgramData and drains/truncates the buffer. Therefore, historical ProgramData at the target slot is the authoritative account state to attempt to retrieve. The buffer is useful corroborating evidence but is not a substitute for verifying deployed ProgramData.

Solana documentation:
https://solana.com/developers/docs/core/programs/program-deployment
https://solana.com/developers/docs/core/accounts/account-types

## What is not yet established

- Whether the user's Alchemy account has Solana Account Archive access enabled.
- Whether slot `480376763` is within that account's available historical coverage.
- Whether the endpoint will return the complete ProgramData data field at this slot.
- Whether the returned executable bytes pass ELF validation and match the deployed program's metadata.

No API key was accessed, exposed, or added. No historical bytes have been retrieved in this stage.

## Next small step

Check whether the repository already has an Alchemy API key configured as a GitHub Actions secret, without printing or exposing its value. If present, add a narrowly scoped retrieval workflow for the exact ProgramData address and slot. If absent, request that the user configure an appropriate secret or choose another archival provider.

## Evidence and references

- Alchemy Account Archive documentation: https://www.alchemy.com/docs/solana/account-archive
- Solana program deployment documentation: https://solana.com/developers/docs/core/programs/program-deployment
- Solana account types documentation: https://solana.com/developers/docs/core/accounts/account-types
- Previous Helius plan failure: Stage 13 report.
- Previous FireWatch byte retrieval 404: Stage 15 report and Stage 16 report.
