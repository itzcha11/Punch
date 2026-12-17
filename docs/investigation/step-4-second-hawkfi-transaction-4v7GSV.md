# Stage 3 — Step 4: Second-transaction confirmation of HawkFi split

Date recorded: 2026-12-17  
Repository: `itzcha11/Punch`  
Branch: `investigate/full-unresolved-attribution`

## Scope

One additional transaction, selected from the existing HjbQfd authority examples:

`4v7GSVhCPhuLVLzmKvLu2XpS2poojNHHiX2si4o1g6mLYfV5pNBsarNKLY7FYaCiJdfKxz6Ykxrq2smQ5H7gUp5Q`

Slot: `480371412`.  
Block time: `2026-12-11 22:33:41 UTC`.

Source files already present on the investigation branch:
- `trade-attribution-unresolved.json`
- `trade-attribution-parsed-batch-00775.json`
- `trade-attribution-authority-account-info.json`

No new chain scan or RPC fetch was run. No application or production code was changed.

## Transaction evidence

The unresolved record classifies this transaction as `no-signer-owner-balance-change`. It contains the same HawkFi program, Meteora fee-claim automation, HjbQfd PDA and 4K3a2uc recipient as the prior sample.

The instruction/log sequence is:

1. HawkFi program `FqGg2Y1...`: `IyfExtensionExecuteV2`.
2. CPI to HawkFi extension `EZiUb6...`: `MeteoraDlmmClaimFee2Automation`.
3. Meteora DLMM `LBUZKh...`: `ClaimFee2`.
4. Token-2022 `transferChecked`: 2,816.595359 PUNCH moves from owner `7EHKrj...` to HjbQfd's token account.
5. Token-2022 `transferChecked`, with HjbQfd as `multisigAuthority`: 225.327628 PUNCH moves from HjbQfd's token account to the token account owned by `4K3a2uc...`.
6. A separate HawkFi `JupiterDynamicCpi` invokes Jupiter `Route` and PumpSwap `SellV2`; 2,591.267730 PUNCH moves from HjbQfd's token account to the PumpSwap pool account.

## Amount reconciliation

PUNCH amounts (6 decimals):

| Movement | PUNCH |
|---|---:|
| Meteora claim received by HjbQfd | 2,816.595359 |
| Paid to 4K3a2uc | 225.327628 |
| Sent to PumpSwap | 2,591.267730 |
| Residual at HjbQfd (one raw unit) | 0.000001 |

The 4K3a2uc amount is the integer-floor result of 8% of the Meteora claim in raw units:
- Claim: 2,816,595,359 raw units.
- 8%: 225,327,628.72 raw units.
- Transfer: 225,327,628 raw units (floor).
- Remaining 92% is routed to PumpSwap, with one raw unit left due to rounding.

The owner balance deltas independently reconcile:
- `7EHKrj...`: -2,816.595359 PUNCH.
- `4K3a2uc...`: +225.327628 PUNCH.
- PumpSwap pool owner `FnMRwJ...`: +2,591.267730 PUNCH.
- HjbQfd: +0.000001 PUNCH net.

## Result

This second independent transaction repeats the same sequence and same approximately 8% allocation to `4K3a2uc...` from the amount claimed from Meteora, with the balance routed into a PumpSwap sell.

That materially strengthens the conclusion that the 4K3a2uc transfer is a systematic HawkFi-program-mediated allocation, rather than a one-off payment.

Still not established: the commercial/legal label for the allocation (referral, protocol share, operator share, or another beneficiary allocation). Also, the 8% denominator demonstrated here is the PUNCH amount claimed from Meteora, not the trader's original input or the proceeds of the subsequent PumpSwap sale.

## Workflow visibility finding

The existing investigation workflows use narrow `push.paths` filters. For example, the candidate-evaluation workflow only runs when its evaluator script, its workflow file, or its named JSON inputs change. The transfer-authority profiler only runs when its script, workflow file, or parsed-batch JSON files change.

A documentation-only commit under `docs/investigation/` matches neither workflow's path filters. Therefore GitHub correctly records the commit but does not start an Actions run. The current documentation commit has no push-triggered workflow runs.

## Change record

- Added this evidence note only.
- No production attribution changes.
- No scripts, workflows, app code, or production data changed.
- No new scans or external RPC requests.
