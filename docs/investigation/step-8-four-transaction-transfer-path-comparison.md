# Stage 3 – Step 8: Compare the four HawkFi transfer paths

## Scope and evidence

Compared the preserved Helius raw-CPI artifacts:
- `three-transaction-raw-cpi` (Steps 3–6): signatures `3CrEhDng...`, `4v7GSVhC...`, `5K85Pj...`.
- `fourth-hawkfi-raw-cpi` (Step 7): signature `51fJLSJf...`.

This is a four-transaction comparison only. No broad scan or production attribution changes.

## Finding A – the two approximately 8% payments

Both confirmed examples have this path:
1. HawkFi `IyfExtensionExecuteV2`.
2. HawkFi extension `MeteoraDlmmClaimFee2Automation`.
3. Meteora DLMM `ClaimFee2`.
4. PUNCH is credited to the HawkFi-controlled token account `HK6HPN...`.
5. A Token-2022 transfer uses `HjbQfd...` as authority, with source `HK6HPN...` and destination `8r1BK...` (owned by `4K3a2uc...`).
6. The later Jupiter/PumpSwap route sells the remaining PUNCH.

Amounts previously reconciled:
- `3CrEhDng...`: claim 13,674.137349; recipient 1,093.930987 (8% floor); PumpSwap receives 12,580.206361; one raw unit remains.
- `4v7GSVhC...`: claim 2,816.595359; recipient 225.327628 (8% floor); PumpSwap receives 2,591.267730; one raw unit remains.

This supports an 8% split of the PUNCH claimed from Meteora in these two transactions.

## Finding B – fourth transaction is a different transfer route

In `51fJLSJf...`, the relevant enclosing HawkFi top-level instruction is `JupiterDynamicCpiExactSourceProfitShare` (top-level index 3). Its inner Token-2022 transfer has:
- Source: `8JDL...`, owned by `7EHKrj...`.
- Destination: `8r1BK...`, owned by `4K3a2uc...`.
- Authority: `HjbQfd...`.
- Recipient net PUNCH increase: 48.989958.

This is a direct source-wallet-to-recipient transfer authorised by the HawkFi PDA. It is not a transfer out of the HawkFi PDA's own PUNCH account, and this transaction's trace does not show the `MeteoraDlmmClaimFee2Automation` / `ClaimFee2` path responsible for the two 8% examples.

Do not calculate a rate by dividing this amount by the transaction-wide net balance change of `7EHKrj...`: that balance includes other flows in the transaction and is not an established fee base.

## Finding C – counterexample has no recipient credit

The `5K85Pj...` counterexample also contains a `JupiterDynamicCpiExactSourceProfitShare` route. However, its recorded Token-2022 transfers do not increase the PUNCH balance owned by `4K3a2uc...`. The PUNCH owner-balance reconciliation remains:
- `7EHKrj...`: -8,324.134861.
- PumpSwap pool: +8,324.134843.
- HawkFi PDA: +0.000018.
- `4K3a2uc...`: no PUNCH increase.

Thus, the presence of the `ExactSourceProfitShare` instruction name alone is also insufficient to predict a payment to `4K3a2uc...`. The actual account list and transfer destination matter.

## Current conclusion

The evidence now shows at least two distinct HawkFi-authorised allocation patterns:
1. **Meteora claim split:** HawkFi PDA receives the claimed PUNCH, then sends approximately 8% from its own token account to `4K3a2uc...`.
2. **Exact-source profit-share path:** HawkFi PDA authorises a direct transfer from a `7EHKrj...` token account to `4K3a2uc...` in the fourth transaction. The counterexample shows the same broad route can execute without crediting that recipient.

The evidence does not yet establish why the exact-source route pays the recipient in one transaction but not the other, nor the business meaning of either allocation. The next narrow investigation should compare the raw HawkFi instruction data and account positions for the two `JupiterDynamicCpiExactSourceProfitShare` cases, then identify the relevant program discriminator/arguments from verified program interface or source material. Do not infer referral or affiliate ownership from these transfers alone.

## Safety record

- Documentation-only investigation branch changes.
- No production attribution, wallet labels, rankings, or application logic changed.
