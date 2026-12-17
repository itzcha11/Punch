# Step 7 – Fourth HawkFi intermediary transaction

**Status:** raw transaction retrieval succeeded; transaction-level balance and CPI inspection completed.

- Signature: `51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL`
- Slot: `480376763`
- Source: GitHub Actions artifact `fourth-hawkfi-raw-cpi`, retrieved from Helius on 2026-12-17.
- Transaction error: none.
- Mint: `DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump`.

## Observed PUNCH balance changes

Balances below are token-owner totals from the transaction's pre/post token balance snapshots:

| Owner | Before | After | Change |
|---|---:|---:|---:|
| `4K3a2uc…` | 225.327629 | 274.317587 | **+48.989958 PUNCH** |
| `7EHKrj…` | 370,699.682781 | 383,408.247740 | **+12,708.564959 PUNCH** |
| PumpSwap pool owner `FnMRw…` | 84,630,268.866204 | 84,617,511.311281 | **−12,757.554923 PUNCH** |
| HawkFi PDA `HjbQfd…` | 0.000032 | 0.000038 | **+0.000006 PUNCH** |

The raw inner-instruction trace contains a Token-2022 transfer in the CPI group for top-level instruction index 3. Its accounts identify `HjbQfd…` as the transfer authority, source token account `8JDL…`, and destination token account `8r1B…` (the destination token account is included in the pre/post balances for owner `4K3a2uc…`). The recipient's net increase is 48.989958 PUNCH.

## Interpretation and limits

This is another transaction in which the 4K3a2uc wallet receives PUNCH while the HawkFi PDA is present and is used as a Token-2022 transfer authority.

It is **not** another example of the previously observed 8% allocation. The recipient increase is approximately **0.3855%** of the 7EHK owner balance increase in this transaction (48.989958 / 12,708.564959). The 7EHK and pool owner balance changes are transaction-wide net changes, not a proven fee base, so this percentage is descriptive only.

This transaction also contains several HawkFi top-level instructions and additional swap/automation CPIs. The evidence does not yet establish the economic meaning of the 48.989958 PUNCH transfer (for example, referral, affiliate, operator, or another protocol allocation). Do not label it as any of those without further evidence.

## Next narrow check

Compare the exact HawkFi instruction variants and Token-2022 transfer amounts across the two previously confirmed ~8% claim-split transactions, the no-payment counterexample, and this transaction. Focus on the instruction data and source/destination token accounts, not merely the presence of the HawkFi PDA.

No production attribution logic or wallet labels were changed.


## Step 8 correction – exact source and destination account trace

The raw CPI artifact was subsequently compared against the three-transaction artifact. The previous percentage comparison (48.989958 divided by the transaction-wide net increase of owner `7EHKrj...`) is not a meaningful fee-rate calculation and should not be used as one.

The inner-instruction group for top-level instruction index 3 contains the relevant Token-2022 transfer:
- Source token account: `8JDLXXteEE28vLMi4ahRfCzR8D8XkX2FXwEhx9GKreQH`, owned by `7EHKrj...`.
- Destination token account: `8r1BK1gE7tKXKizvJ6pcq2xU76CMFgB5vpfFzKyMzWmX`, owned by `4K3a2uc...`.
- Transfer authority: `HjbQfd...`.
- Enclosing top-level HawkFi instruction: `JupiterDynamicCpiExactSourceProfitShare`.

Therefore the observed 48.989958 PUNCH credit is a direct source-wallet-to-recipient transfer authorised by the HawkFi PDA. It is not a transfer out of the HawkFi PDA's own PUNCH balance and is not part of the same Meteora `ClaimFee2` split seen in Steps 3 and 4.

The two approximately 8% examples instead have a Token-2022 transfer from the HawkFi-controlled token account `HK6HPN...` to the same recipient token account `8r1BK...`, with `HjbQfd...` as authority, inside the `MeteoraDlmmClaimFee2Automation` path.

This correction supersedes the earlier descriptive percentage comparison. It does not establish the commercial meaning or configured rate of the `ExactSourceProfitShare` transfer.
