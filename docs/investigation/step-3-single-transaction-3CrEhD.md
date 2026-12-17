# Stage 3 — Step 3: Single-transaction intermediary verification

Date recorded: 2026-12-17  
Repository: `itzcha11/Punch`  
Branch: `investigate/full-unresolved-attribution`  
Base commit inspected: `7335c05fa143fb6da522112c606d808c3d8b820e`

## Scope

One transaction only:

`3CrEhDngfaG44hQypNANMH7RNFNkHzuRq5Nqc7HLYa1u29VBCUdWXW12uCg634ZdaVJy1QNXKi3UHUhKegLWzWcr`

Slot `480368036`; block time `2026-12-11 22:21:35 UTC`.

Evidence was read from the existing branch files:
- `trade-attribution-unresolved.json` (the transaction is unresolved item index 1211; reason: `no-signer-owner-balance-change`).
- `trade-attribution-parsed-batch-00775.json` (contains the complete parsed transaction record; batch starts at index 775).
- `trade-attribution-authority-account-info.json` (HjbQfd account classification and transfer profile).

No RPC re-fetch, broad scan, production data change, or attribution-rule change was performed.

## Findings

### 1. HjbQfd is a HawkFi-controlled PDA

The account-enrichment record identifies:

- Address: `HjbQfdBswHfNgky58weBvuYxWSQGFyJ5B367MbtELSr3`
- Owner program: `FqGg2Y1FNxMiGd51Q6UETixQWkF5fB92MysbYogRJb3P` (HawkFi)
- `isOnCurve: false`
- `addressType: off-curve-pda`
- `accountClass: program-owned-account`

Across the existing 12,832-transaction profile, this authority appears in 264 transactions and 628 PUNCH transfer records. It is not a transaction signer in those records. Its recorded destination-owner counts include 212 transfers to `4K3a2uc...`, 209 to `7EHKrj...`, and 167 to the PumpSwap pool owner `FnMRwJ...`.

### 2. Instruction and CPI sequence in this transaction

The parsed logs show this sequence:

1. HawkFi top-level instruction: `IyfExtensionExecuteV2`.
2. CPI to `EZiUb6ydWpR3ciizBTJ1J36KCqLyPKVjh4yZEJbs5Uno`: `MeteoraDlmmClaimFee2Automation`.
3. CPI to Meteora DLMM (`LBUZKh...`): `ClaimFee2`.
4. Token-2022 `transferChecked`: `7EHKrj...`'s PUNCH token account transfers 13,674.137349 PUNCH to the token account owned by HjbQfd.
5. A second Token-2022 `transferChecked`, with HjbQfd as `multisigAuthority`: 1,093.930987 PUNCH is transferred to the token account owned by `4K3a2uc...`.
6. A separate HawkFi top-level instruction, `JupiterDynamicCpi`, invokes Jupiter `Route`, which invokes PumpSwap `SellV2`. The remaining 12,580.206361 PUNCH is transferred from HjbQfd's token account to the PumpSwap pool's token account.

### 3. Token balance reconciliation

All amounts below are PUNCH (6 decimals).

| Owner / destination | Net PUNCH change |
|---|---:|
| `7EHKrj...` (source owner) | -13,674.137349 |
| `HjbQfd...` (intermediary) | +0.000001 |
| `4K3a2uc...` (recipient) | +1,093.930987 |
| PumpSwap pool owner `FnMRwJ...` | +12,580.206361 |

The transfers reconcile to the raw unit: 13,674.137349 received = 1,093.930987 paid to 4K3a2uc + 12,580.206361 sent to PumpSwap + 0.000001 left at HjbQfd.

### 4. Is the 4K3a2uc payment a fee, and what is the percentage?

The 4K3a2uc payment is not separately labelled by an instruction named `Fee` or `Referral`. It is, however, a direct HjbQfd-authorised Token-2022 transfer immediately following the Meteora fee-claim CPI, inside the same HawkFi `IyfExtensionExecuteV2` execution.

Numerically, 1,093,930,987 raw units is the integer-floor result of 8% of the 13,674,137,349 raw units received from the Meteora claim (the exact 8% product has a fractional raw unit). The remaining 92% is sent to PumpSwap, with one raw unit left at HjbQfd due to rounding.

**Important distinction:** this proves an approximately 8% split of the PUNCH amount claimed from Meteora in this transaction. It does **not** prove that 4K3a2uc receives 8% of the subsequent PumpSwap sale amount or 8% of the trader's original swap input. Relative to the amount actually sold to PumpSwap, the payment is approximately 8.69565%.

## Conclusion

For this transaction, HjbQfd is not behaving like an ordinary trader wallet. It is a HawkFi-owned off-curve PDA that receives PUNCH from a Meteora fee-claim flow, routes approximately 8% to `4K3a2uc...`, and sends the remaining approximately 92% into a PumpSwap sell.

This is strong evidence that the 4K3a2uc payment is a program-mediated fee/revenue-share distribution from claimed PUNCH. The exact business meaning (referral, protocol share, operator payment, or another allocation) is **not proven** by this transaction alone. The 8% calculation is proven against the Meteora claim amount, not the subsequent swap amount.

## Change / safety record

- Production attribution: unchanged.
- Production leaderboard and wallet statistics: untouched.
- Scripts and workflows: unchanged.
- Existing datasets: preserved.
- This note is documentation-only on the investigation branch.
