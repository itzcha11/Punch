# Stage 3 – Step 14: Correct historical HawkFi upgrade identified

## Scope

Rechecked HawkFi's public upgrade chronology after the failed Helius historical-account request. This stage identifies the upgrade active before the transaction at slot `480376763`; it does not claim to have recovered or hashed the executable bytes.

## 1. Target transaction

- HawkFi program: `FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P`
- ProgramData account: `BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr`
- Transaction under investigation: `51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL`
- Transaction slot: `480376763`

## 2. Earlier upgrade discovered

FireWatch records a finalized HawkFi program upgrade:

- Signature: `Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T`
- Slot: `475826552`
- Buffer account: `GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd`
- Authority: `HjhP5euRE9Ysmbdq3BuvWVvEM8SAJ76drEuAa7qAZrMo`
- ProgramData: `BNRUtnCb1st7ZwawkeXS73tna8TuNhAHDojnkjBZ2oGr`
- FireWatch finality: `finalized`

FireWatch's raw event reports:
- `program_bytes_chunk_count: 1902`
- `program_bytes_observed_extent: 1924096`
- `program_bytes_ordering_known: true`
- `program_bytes_missing_ranges: []`
- `program_bytes_length_known: false`
- `program_bytes_len: null`
- `program_bytes_available: false`
- `program_bytes_sha256: null`
- `program_bytes_incomplete_reason: unknown_program_length`

This is a useful recovery lead, but not yet a complete binary artifact or verified executable hash.

## 3. Later upgrade confirms the target is between two upgrades

FireWatch also records a subsequent finalized upgrade at slot `482323483`, using buffer `J1LdQjShourhdvGbvAx2UZKWioVpBB8LzwmRoGCK51Nk`.

The target transaction slot is strictly between the two recorded upgrades:

`475826552 < 480376763 < 482323483`

Solana's upgradeable-loader documentation states that the new bytecode becomes effective in the next slot after an upgrade. Therefore the executable relevant to the target transaction should be the version introduced by the `475826552` upgrade, unless another intervening upgrade exists. The public FireWatch HawkFi event feed should be checked for completeness before treating this as final chronology.

## 4. Recovery route

The earlier upgrade's buffer account is now the most targeted recovery source. Next, investigate whether the ordered program bytes can be retrieved from FireWatch's program-version byte endpoint or independently reconstructed from the buffer account's loader write transactions using ordinary transaction-history RPC methods.

This avoids relying on Helius `getHistoricalAccountInfo`, which failed because the current Helius plan does not expose that method. Do not substitute the current ProgramData account or the later upgrade's binary.

## 5. Conclusions and limits

Established:
- A finalized upgrade is recorded at slot `475826552`, before the target transaction.
- A later finalized upgrade is recorded at slot `482323483`, after the target transaction.
- The earlier event identifies the buffer account and reports 1,902 ordered chunks with no reported missing ranges.

Not established:
- That the FireWatch upgrade-event list is exhaustive for the interval.
- The exact executable length or SHA-256 for the `475826552` version.
- That the 1,924,096-byte observed extent is the complete ELF.
- The historical ProgramData account bytes at slot `480376763`.

## Sources

- FireWatch earlier HawkFi upgrade and raw event payload: https://watch.ferno.ag/events/Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- FireWatch later HawkFi upgrade and raw event payload: https://watch.ferno.ag/events/4R4ysqs3rEQMcz6fvZbNFtY6tjkSM4eVrNVZzCU5fjPvP7yCcMP4b6dwgVgvqnFBX9wxp5JuXxs1BMdNPcks9irc%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Solana program deployment and upgrade semantics: https://solana.com/developers/docs/core/programs/program-deployment
- Previous chronology and ProgramData identification: `docs/investigation/step-12-hawkfi-programdata-and-upgrade-chronology.md`
- Failed historical account retrieval preparation: `docs/investigation/step-13-historical-programdata-retrieval-prepared.md`

## Safety record

Documentation-only investigation. No production attribution logic, wallet labels, or production data changed.
