# Stage 3 – Step 11: HawkFi program interface and version-pinning check

## Scope

Checked the public program metadata for HawkFi program `FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P` and compared its recorded upgrade history with the transaction already analysed in Step 7. This stage does not attempt a full binary decompilation.

## 1. Public interface metadata

The public SolanaPrograms record identifies the program as:
- Name: Hawksight Index Yield Farming.
- Framework: Anchor 0.x.
- Crate label: `index-yield-farming`.
- Interface: no on-chain IDL is listed.
- Source paths exposed by the metadata include `instructions/jupiter_dynamic_cpi`.

The listed handler set includes both:
- `JupiterDynamicCpiExactSource`
- `JupiterDynamicCpiExactSourceProfitShare`

The same record says these two handlers were added in a program upgrade approximately four months before the current metadata snapshot. This supports that the handler existed well before the December transaction under investigation, but it is not an authoritative source-code or account-schema publication.

## 2. Version chronology matters

The fourth transaction analysed in Step 7 is at slot:

`480376763`

A separate public upgrade-monitor record reports a HawkFi program upgrade at slot:

`482323483`

The reported upgrade is later than the transaction by 1,946,720 slots. Therefore, the current program version must not automatically be treated as the exact binary that executed the earlier transaction.

The upgrade-monitor record reports a finalized upgrade and available program bytes, but its publication is marked not ready and it does not provide a verified source/IDL in the retrieved record. This is a lead for version-specific binary analysis, not proof of the old handler's implementation.

## 3. What we can now say

- The discriminator match from Step 10 is consistent with the publicly listed Anchor handler `JupiterDynamicCpiExactSourceProfitShare`.
- Public metadata identifies the likely source module path as `instructions/jupiter_dynamic_cpi`.
- No on-chain IDL is listed by the program metadata.
- At least one later program upgrade occurred after the transaction's slot. Any attempt to recover account roles or calculation logic from a current binary must first pin the binary version to the transaction's execution slot.

## 4. Next smallest technical step

Recover the program-data version that was active at slot `480376763`, rather than analysing only the latest deployed bytes. Then inspect the `jupiter_dynamic_cpi` implementation or decompiled handler for the profit-share variant.

If the historical executable cannot be recovered or reliably matched, report that limitation rather than presenting a current-version account layout as historical fact.

## Sources

- Program/interface and upgrade history: https://solanaprograms.dev/p/FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Later upgrade event and slot: https://watch.ferno.ag/events/4R4ysqs3rEQMcz6fvZbNFtY6tjkSM4eVrNVZzCU5fjPvP7yCcMP4b6dwgVgvqnFBX9wxp5JuXxs1BMdNPcks9irc%3A2.0%3Aprogram_upgraded%3AFqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Transaction slot: `docs/investigation/step-7-fourth-hawkfi-transaction-51fJLS.md`

## Safety record

Documentation-only investigation. No production attribution logic, wallet labels, or production data changed.
