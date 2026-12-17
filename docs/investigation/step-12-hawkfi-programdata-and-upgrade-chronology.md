# Stage 3 – Step 12: ProgramData account identified; upgrade chronology conflict recorded

## Scope

Pinned the HawkFi program's ProgramData account using public explorer metadata and checked the two available deployment-history indicators against the transaction slot. No RPC account bytes were downloaded in this stage, and no binary was decompiled.

## 1. ProgramData account

HawkFi program:
`FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P`

ProgramData account reported by both Solscan's program page and the FireWatch upgrade event:
`BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr`

This is the account whose data stores the executable bytes for an upgradeable-loader program. The Program account points to the ProgramData account; ProgramData stores the deployment slot, optional upgrade authority, and executable bytes.

## 2. Conflicting deployment chronology

Transaction being investigated:
- Signature: `51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL`
- Slot: `480376763`

Two public metadata sources disagree:
- Solscan currently reports a last deployed slot of `439624643`, which is earlier than the transaction.
- FireWatch reports a finalized program-upgrade event at slot `482323483`, which is later than the transaction, and names the same ProgramData account.

The FireWatch event is 1,946,720 slots after the transaction. The discrepancy means we must not infer the historical executable version from either page's summary field alone. Solscan's reported last-deployed slot may be stale or may reflect a different interpretation; the FireWatch event needs transaction-level corroboration.

## 3. Technical implication

For an upgradeable Solana program, the ProgramData account holds the executable bytes and its metadata includes the last deployment slot. A current account read only returns the latest state; it cannot by itself prove the bytes that were active at slot `480376763`.

A historical account-state service or a reconstruction from every relevant ProgramData write is required to recover the bytes active at the transaction slot. The public Solana RPC documentation describes ordinary account reads as current-state reads; historical providers may expose slot-specific account-state queries.

## 4. Next smallest step

Query the ProgramData account `BNRUtn...` at slot `480376763` using an archival Solana account-state endpoint. Record:
- returned context slot,
- ProgramData deployment-slot metadata,
- whether the account existed,
- byte length and SHA-256 of executable bytes (if returned).

Then compare the deployment slot and byte hash with the later upgrade event. Do not decompile or assign account roles until the historical bytes are pinned.

## Sources

- Solscan program page (ProgramData and reported last deployed slot): https://solscan.io/account/FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- FireWatch finalized upgrade event (ProgramData, slot, buffer, byte hash): https://watch.ferno.ag/events/4R4ysqs3rEQMcz6fvZbNFtY6tjkSM4eVrNVZzCU5fjPvP7yCcMP4b6dwgVgvqnFBX9wxp5JuXxs1BMdNPcks9irc%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Solana program deployment documentation: https://solana.com/developers/docs/core/programs/program-deployment
- Historical account-state method overview: https://www.alchemy.com/docs/solana/account-archive
- Transaction slot: `docs/investigation/step-7-fourth-hawkfi-transaction-51fJLS.md`

## Safety record

Documentation-only investigation. No production attribution logic, wallet labels, or production data changed.
