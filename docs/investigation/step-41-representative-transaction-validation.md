# Stage 41 – Representative transaction evidence validation

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope and method

Read-only validation of four representative transactions selected from the existing 12,832-signature PUNCH parsed evidence set. The audit compared the stored transaction-level pre/post PUNCH token balances, token-account owners, PUNCH transfer edges, signers/fee payer, route program IDs, swap labels, and invocation logs against the candidate evaluator's selected wallet and direction.

Important limitation: this is an independent rule-level review of the saved parsed transaction records, not a fresh RPC retrieval from a second provider. It validates whether the candidate rule is consistent with the available transaction evidence; it does not establish cryptographic provenance or prove beneficial ownership beyond the parsed account-owner fields.

No production code, production attribution, wallet labels, or live data were changed.

## Results

### 1. Pump.fun – separate signer and destination owner

Signature: `3BmLbFTXdcfUZKakfS8zDr3wTcyhDVXyxXPcE6Q1xF3YhzkKcASy9naYjPcj3eM65G6fRzQdWHKher8FqqP3DNFi`

- Fee payer and sole signer: `FSYnDA1MW6GjJhRYGBsPgRCfdSWRmU6N144Apw5J5Xwi`.
- The PUNCH token account post-balance is owned by `72HybDxrH1Wafz1wcdUVn2xrmk9S6syLd5kUh8xRbW4t`, with a positive delta of 6,185,623,259,987 raw units.
- The transaction's swap labels include `Swap2WithDestination` and `BuyV3`; the Pump.fun program is present in the execution trace.
- The PUNCH transfer path terminates at the token account owned by 72HybD. The signer is not that owner.

Assessment: strong support that 72HybD is the PUNCH recipient/trader-side wallet for this buy. It is a concrete counterexample to requiring the changed owner to be a signer. This supports retaining token-account owner evidence, but does not prove that every unique owner delta is a trader.

### 2. PumpSwap – separate signer, program-owned pool and off-curve intermediary

Signature: `5UXXbvgf1GubbAbSZdJwL7Q6xgAGcYebXSxmm1GHir7eoARKeuZ1xnRZz2Q9Xs5Xok2etGMyneyBB22VpNNW6BrN`

- Fee payer and sole signer: `5jahCqsAv9MSDeoE8sAhY2HP1dakWTW2zcpxe63nYsUq`.
- The selected receiving owner is `Esg9LVG3VvQhZyNAVRbtCrzzMqMb4ABeo59M1PSpxR5D`, with a positive PUNCH delta of 2,281,820,947,774 raw units.
- The transfer path includes `FnMRwJWA9N4j4GjdXhvt2DHuS6XC4aCpfubrWbmSHmVT`, classified as PumpSwap-program-owned, and `35dszeQQQzkMvjcmyrPWPnN5ZyK9ZjYkNp9kKXZWMvji`, classified as a system-owned off-curve PDA.
- The trace includes PumpSwap `BuyExactQuoteIn`.

Assessment: strong support for Esg9 as the receiving trader-side wallet in this example. Neither the fee payer nor signer identifies that wallet. Pool/PDA ownership and the explicit buy trace provide corroborating route context.

### 3. HawkFi / Meteora / PumpSwap – mixed transaction with a conflicting signal

Signature: `W2n61J7KvfiEtG2zt81MWGCLzaRYzK1h5vmLW6NLpi7wzYsJzyngYDykDmJccKj34TMSGxQoiCQ15eAR1Rof4N8`

- Fee payer/signers are HawkFi-related addresses, not `4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh`.
- 4K3a2uc has a positive PUNCH delta of 143,360,436 raw units.
- Other PUNCH owner deltas include a Meteora program-owned account decreasing by 26,154,174,559 and a PumpSwap program-owned account increasing by 26,010,814,123 raw units.
- The transaction includes HawkFi, Meteora DLMM, Jupiter and PumpSwap execution. Its swap label includes `SellV2`, while the selected 4K3a2uc delta is positive.
- The trace also includes Meteora liquidity removal, fee-claim and position-close operations.

Assessment: do not accept the candidate evaluator's `4K3a2uc = buy` result as validated. This is a multi-action transaction with liquidity-management operations and conflicting direction evidence. The small positive 4K3a2uc movement may be a fee/claim or another side-flow rather than the trader's principal swap flow. The stored evidence reviewed here is insufficient to decide the economic trader and direction confidently. Keep this case unresolved pending instruction/account-level reconciliation.

This is a material warning: one unique non-zero on-curve owner delta plus a program/PDA counterparty is not, by itself, sufficient for high-confidence attribution in every routed transaction.

### 4. HawkFi-routed buy – repeated 4K3a2uc recipient evidence

Signature: `51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL`

- Fee payer/signers are HawkFi-related addresses, not 4K3a2uc.
- 4K3a2uc receives a positive PUNCH delta of 48,989,958 raw units.
- The route includes HawkFi, Meteora DLMM and PumpSwap program execution.
- The transaction's swap label is `BuyExactQuoteInV2`.
- The receiving owner and positive PUNCH flow agree with the buy-side instruction context.

Assessment: strong support for 4K3a2uc as the receiving trader-side wallet in this transaction. This is corroborative evidence for the separate-signer pattern, not evidence that all HawkFi transactions use the same fee percentage or attribution structure.

## Stage 41 conclusions

1. The scanner's signer-owner intersection is demonstrably too restrictive: the Pump.fun, PumpSwap and HawkFi examples contain a trader-side PUNCH owner distinct from the fee payer/signers.
2. Token-account ownership plus net PUNCH delta can identify credible trader-side wallets in simple/consistent examples.
3. The same rule can overstate confidence in complex multi-action routes. The W2n61... example must remain unresolved because the selected wallet's positive delta conflicts with a `SellV2` route and coincides with liquidity/fee-claim activity.
4. Swap labels are useful context but must be scoped to the instruction that actually moves the trader's PUNCH, not merely any swap-like instruction in the transaction.
5. The replacement logic needs to distinguish principal swap flows from LP fee claims, liquidity deposits/withdrawals, position closures, rewards and other incidental PUNCH transfers.
6. Do not introduce a universal 8% fee rule. Fee evidence is transaction- and route-specific.

## Next stage

Stage 42 should extend this validation with targeted transaction decomposition:
- map each PUNCH transfer to its exact outer/inner instruction and invocation stack;
- separate principal swap transfers from liquidity/fee/claim movements;
- compare pre/post balances for all user-owned PUNCH accounts, not only one selected owner;
- validate both buy and sell cases per route family;
- quantify which patterns are safe, ambiguous, or unresolved before changing the candidate evaluator.

Production remains untouched.
