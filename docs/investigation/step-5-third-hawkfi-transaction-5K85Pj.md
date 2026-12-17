# Stage 3 – Step 5: Third HawkFi transaction (5K85Pj)

## Scope
One transaction only, selected from the existing `trade-attribution-parsed-batch-00775.json` on branch `investigate/full-unresolved-attribution`. No RPC re-fetch, broad scan, production changes, or attribution-rule changes were performed.

## Transaction
- Signature: `5K85Pj6dqrUu8WCMNRCDssUjcd7fzd4ZCwRHSSzzmdxrWNcD9wXCso6qt53wVfuXJtet8YFz7wXWFnziix1yQpAJ`
- Slot: `480373661`
- Block time: `2026-12-11 22:41:43 UTC`
- Existing unresolved reason: `no-signer-owner-balance-change`
- Signers: `HAWK3BVnwptKRFYfVoVGhBc2TYxpyG9jmAbkHeW9tyKE` and `dche7M2764e8AxNihBdn7uffVzZvTBNeL8x4LZg5E2c`
- Relevant program IDs in the parsed transaction: HawkFi `FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P` and Associated Token Account program `ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL`.

## PUNCH owner balance changes
All amounts below use the parsed raw token balances (6 decimals).

| Owner | Raw delta | PUNCH delta |
|---|---:|---:|
| Source `7EHKrj...` | -8,324,134,861 | -8,324.134861 |
| PumpSwap pool owner `FnMRwJ...` | +8,324,134,843 | +8,324.134843 |
| HawkFi PDA `HjbQfd...` | +18 | +0.000018 |
| Wallet `4K3a2uc...` | No PUNCH delta recorded | 0 |

The source decrease is reconciled by the pool increase plus 18 raw units credited to the HawkFi PDA. The wallet `4K3a2uc...` is present among the transaction account keys (and an associated-token-account instruction references it for wrapped SOL), but its PUNCH owner balance does not increase in this transaction.

## Interpretation
This is a useful counterexample to the two previously documented transactions. Those two showed a near-8% PUNCH allocation to `4K3a2uc...` alongside a PumpSwap sale. This transaction does **not** show that allocation: almost the entire PUNCH decrease from `7EHKrj...` is reflected at the PumpSwap pool owner, with only 18 raw units credited to `HjbQfd...`; there is no PUNCH balance increase for `4K3a2uc...`.

Therefore, presence of the HawkFi PDA `HjbQfd...` in a transaction is not sufficient evidence that wallet `4K3a2uc...` received a PUNCH fee/share. The earlier 8% pattern appears conditional on the specific transaction path/instruction composition, not universal across every HawkFi-mediated transaction in this sample.

## Limits / next check
This parsed record does not by itself identify the commercial meaning of the two earlier 8% allocations, nor prove why this transaction follows a different path. Next small step: compare the decoded inner-instruction sequence for this transaction against the two earlier fee-claim transactions, focusing on whether the Meteora `ClaimFee2` CPI is present and whether a PUNCH transfer with `HjbQfd...` as authority targets a token account owned by `4K3a2uc...`.
