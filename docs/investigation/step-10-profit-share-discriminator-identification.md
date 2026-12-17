# Stage 3 – Step 10: Anchor discriminator resolves to profit-share instruction

## Scope

Resolved the eight-byte HawkFi instruction discriminator recorded in Step 9. This stage used the existing transaction evidence and public program metadata only. No new transaction scan or production changes.

## 1. Discriminator calculation

Observed discriminator in both transactions:

`51a9ddde18ccc74b`

HawkFi's program is identified publicly as the Hawksight Index Yield Farming program. The public program explorer identifies its framework as Anchor 0.x and lists an instruction named `JupiterDynamicCpiExactSourceProfitShare` (alongside `JupiterDynamicCpiExactSource`). It also reports that no IDL is published on-chain.

For Anchor instructions, the discriminator is the first 8 bytes of:

`SHA256("global:" + snake_case_instruction_name)`

Calculating this for:

`global:jupiter_dynamic_cpi_exact_source_profit_share`

produces:

`51a9ddde18ccc74b`

This is an exact match to the discriminator observed in both raw transactions. The alternate `JupiterDynamicCpiExactSource` name does not produce this discriminator.

## 2. What this establishes

The Step 9 instruction can now be identified with high confidence as:

`JupiterDynamicCpiExactSourceProfitShare`

This is stronger than a label-based guess: the program explorer lists that handler, identifies the program as Anchor, and the Anchor discriminator calculation exactly matches the raw instruction bytes.

The name indicates a profit-share variant of the exact-source Jupiter dynamic CPI instruction. It does not, by itself, establish the business purpose of the recipient, the recipient's identity/control, the percentage, or the exact amount base.

## 3. Link to the observed transactions

- In `51fJLS...`, the instruction includes recipient token account `8r1BK...`; its CPI trace transfers 48.989958 PUNCH to that account, owned by `4K3a2uc...`.
- In `5K85Pj...`, the same instruction discriminator appears but `8r1BK...` is absent from its account list; no positive PUNCH transfer to that recipient is observed.

This is consistent with the profit-share instruction receiving a destination account as an instruction account in cases where a share is paid. The exact account semantics and calculation still require source/IDL or further controlled transaction comparisons.

## 4. Remaining questions

1. What is the exact account order and role schema for `JupiterDynamicCpiExactSourceProfitShare`?
2. Which account or configuration determines the profit-share recipient?
3. How is the share amount calculated, and what is its base?
4. Is the destination wallet `4K3a2uc...` controlled by the user, an integration, or another party? The on-chain evidence here does not answer this.

## Sources and reproducibility

- Public program metadata: https://solanaprograms.dev/p/FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Program account: https://solscan.io/account/FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P
- Prior raw transaction comparison: `docs/investigation/step-9-exact-source-recipient-account-comparison.md`
- Discriminator recipe: first 8 bytes of SHA-256 over the Anchor `global:` namespace plus snake_case instruction name.

Third-party program metadata is not a verified IDL or source listing. Treat the semantic mapping as a high-confidence discriminator match, not as a substitute for the program's authoritative account schema.

## Safety record

Investigation documentation only. No production attribution logic, wallet labels, or production data changed.
