# Stage 3 – Step 4: Three-transaction CPI comparison

Date: 2026-12-17  
Repository: itzcha11/Punch  
Branch: investigate/full-unresolved-attribution  
Base commit: 274f9baa3a800dba073039b66fd699a626722107

## Scope

Inspected only the three signatures requested by the dedicated Helius retrieval workflow. Raw source: GitHub Actions artifact `three-transaction-raw-cpi`, artifact ID `17104769382`, from run `50033689059`.

All three transactions were returned by finalized `getTransaction` calls, with no transaction execution errors. The artifact preserves account keys, top-level instructions, inner CPI instructions, logs, and PUNCH pre/post token balances.

## Repeated 8% payment evidence

### Transaction 1

Signature: `3CrEhDngfaG44hQypNANMH7RNFNkHzuRq5Nqc7HLYa1u29VBCUdWXW12uCg634ZdaVJy1QNXKi3UHUhKegLWzWcr`

The logs identify a HawkFi extension execution containing `MeteoraDlmmClaimFee2Automation` / `ClaimFee2`. The token-program log records a transfer of 1,093,930,987 raw PUNCH units (1,093.930987 PUNCH) to token account `8r1BK1gE7tKXKizvJ6pcq2xU76CMFgB5vpfFzKyMzWmX`, whose token-balance owner is `4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh`.

The source PUNCH balance falls by 13,674.137349 PUNCH. The subsequent route receives 12,580.206361 PUNCH. The recipient payment is exactly 8% of the claimed amount.

### Transaction 2

Signature: `4v7GSVhCPhuLVLzmKvLu2XpS2poojNHHiX2si4o1g6mLYfV5pNBsarNKLY7FYaCiJdfKxz6Ykxrq2smQ5H7gUp5Q`

The same `MeteoraDlmmClaimFee2Automation` / `ClaimFee2` pattern appears. The token-program log records 225,327,628 raw PUNCH units (225.327628 PUNCH) transferred to the same token account owned by 4K3a2uc.

The source PUNCH balance falls by 2,816.595359 PUNCH. The 4K3a2uc payment is again exactly 8%. The remaining 2,591.267730 PUNCH is reflected in the subsequent route balance.

## Third transaction: related but not the same payout

Signature: `5K85Pj6dqrUu8WCMNRCDssUjcd7fzd4ZCwRHSSzzmdxrWNcD9wXCso6qt53wVfuXJtet8YFz7wXWFnziix1yQpAJ`

This transaction contains the explicit HawkFi instruction label `JupiterDynamicCpiExactSourceProfitShare`, followed by Jupiter routing and a PumpSwap sell. It is useful evidence that the HawkFi extension has a separately named exact-source profit-share execution path.

However, this transaction does **not** show a PUNCH payment to 4K3a2uc: that wallet is not among the transaction's PUNCH balance changes. The HjbQfd-owned PUNCH token account changes only by 18 raw units in the recorded balance set. Do not treat this third transaction as a third confirmation of the 8% recipient payment.

## Assessment

- Two independent transactions show the same exact 8% PUNCH payment to a token account owned by 4K3a2uc during HawkFi-mediated Meteora fee claims.
- The payment is embedded in the HawkFi extension CPI execution, not merely a later unrelated wallet transfer.
- The third transaction independently confirms a HawkFi instruction named `JupiterDynamicCpiExactSourceProfitShare`, but it does not connect that instruction to the 4K3a2uc recipient.
- The evidence strongly supports a recurring 8% distribution to 4K3a2uc from these Meteora fee-claim flows.
- It does not yet establish the legal/economic identity of the beneficiary (for example, referral, affiliate, protocol beneficiary, or another revenue recipient), nor prove that every HawkFi fee path uses the same rate.

## Next narrow step

Inspect one more transaction from the existing HjbQfd dataset that has the same `MeteoraDlmmClaimFee2Automation` path, and check whether its transfer to 4K3a2uc is again 8%. Do not run a broad scan. Do not alter production attribution.

## Change boundary

This report records evidence only. No production attribution, application scripts, workflows, or deployment configuration are changed by this report.
