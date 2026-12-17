# Stage 42 – Instruction-level decomposition findings

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope

Fetched the four Stage 41 representative transactions again from finalized Solana transaction data using `getTransaction(jsonParsed)`. Captured outer and inner instructions, PUNCH token-account owners, PUNCH transfer authorities and edges, pre/post owner balances, signers, fee payer and execution logs.

Evidence artifact: GitHub Actions run 50064336679, artifact `stage42-transaction-decomposition`.

This is a four-transaction diagnostic sample, not a mint-wide validation. It does not justify a production rule change.

## Results

### 1. Pump.fun – separate signer and recipient owner confirmed

Signature: `3BmLbFTXdcfUZKakfS8zDr3wTcyhDVXyxXPcE6Q1xF3YhzkKcASy9naYjPcj3eM65G6fRzQdWHKher8FqqP3DNFi`

- Sole signer/fee payer: `FSYnDA1MW6GjJhRYGBsPgRCfdSWRmU6N144Apw5J5Xwi`.
- PUNCH moves through an intermediate token account and terminates in an account owned by `72HybDxrH1Wafz1wcdUVn2xrmk9S6syLd5kUh8xRbW4t`.
- That owner has a positive net PUNCH delta of 6,185,623,259,987 raw units.
- The execution logs include `Swap2WithDestination` and `BuyV3`.

Assessment: recipient-owner evidence is stronger than signer-only attribution for this example. The intermediate account owner is not the final recipient.

### 2. PumpSwap – trader recipient separated from signer and route PDA

Signature: `5UXXbvgf1GubbAbSZdJwL7Q6xgAGcYebXSxmm1GHir7eoARKeuZ1xnRZz2Q9Xs5Xok2etGMyneyBB22VpNNW6BrN`

- Sole signer/fee payer: `5jahCqsAv9MSDeoE8sAhY2HP1dakWTW2zcpxe63nYsUq`.
- PUNCH passes from a PumpSwap program-owned account through a system-owned off-curve account and terminates at an account owned by `Esg9LVG3VvQhZyNAVRbtCrzzMqMb4ABeo59M1PSpxR5D`.
- The receiving owner has a positive net delta of 2,281,820,947,774 raw units.
- Execution logs include `BuyExactQuoteIn`.

Assessment: the route has a multi-hop transfer chain; selecting the first non-program owner or the signer would be incorrect. The final receiving owner is supported in this example.

### 3. HawkFi / Meteora – the 4K3a2uc positive delta is not evidence of a buy

Signature: `W2n61J7KvfiEtG2zt81MWGCLzaRYzK1h5vmLW6NLpi7wzYsJzyngYDykDmJccKj34TMSGxQoiCQ15eAR1Rof4N8`

- The logs show Meteora liquidity removal and fee-claim operations before a Jupiter-routed `SellV2`.
- The main PUNCH movement is a decrease of 26,154,174,559 raw units from one owner and an increase of 26,010,814,123 raw units at the PumpSwap program-owned account.
- `4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh` receives 143,360,436 raw units through a separate transfer.
- That receipt is about 0.55% of the largest positive owner movement in the transaction.

Assessment: the earlier candidate's `4K3a2uc = buy` interpretation is contradicted by the transaction-level route context. Its small positive delta occurs in a transaction containing liquidity/fee operations and an explicit sell. It must not be classified as a buy based on delta sign alone. The exact economic purpose of the 4K3a2uc transfer remains to be established from instruction-stack and protocol-account semantics.

### 4. HawkFi / Meteora – 4K3a2uc receives a small side-flow during a buy route

Signature: `51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL`

- Logs include Meteora liquidity withdrawal, Jupiter route execution and `BuyExactQuoteInV2`, followed by additional liquidity add operations.
- The largest owner movement is a 12,757,554,923 raw-unit decrease from a PumpSwap program-owned owner and a 12,708,564,959 raw-unit increase at another owner.
- `4K3a2uc` receives 48,989,958 raw units, about 0.385% of the largest positive owner movement.
- The main destination owner is not 4K3a2uc.

Assessment: the presence of a positive 4K3a2uc delta in a buy-labelled transaction does not establish that 4K3a2uc is the buyer. This transaction also contains liquidity operations and multiple user/program owners. The small transfer's role remains unresolved.

## Stage 42 conclusions

1. Two simple routed buy examples support following the PUNCH transfer chain to the final token-account owner rather than requiring that owner to be the signer.
2. The two HawkFi examples show why a positive delta on 4K3a2uc cannot automatically be interpreted as its own buy. In one case it receives a side-flow during an explicit sell; in another it receives a small side-flow while a different owner receives the principal movement in a buy-labelled route.
3. A transaction-level swap label is not enough to classify every PUNCH owner delta in a multi-action transaction. Direction must be attached to the specific transfer path and actor.
4. These four examples do not establish the exact fee/referral semantics of the small 4K3a2uc transfers. Do not label them as an 8% fee or use them to infer a universal fee rate.
5. The current scanner's signer-owner intersection is too restrictive for routed buys, while a naive positive-delta recipient rule would create false trader attributions.
6. No production code, wallet labels, live data, or production attribution was changed.

## Next stage

Stage 43 should scale instruction-aware analysis across the full unresolved population, not just the four examples. It should:
- stratify by route family and instruction family;
- trace all PUNCH transfers through account owners and authorities;
- distinguish principal swap legs from fee/claim, LP, reward and incidental movements;
- keep per-owner direction separate from transaction-level direction;
- report confidence, unresolved reasons and evidence coverage;
- measure precision on both buy and sell samples before changing the candidate evaluator.

The 8% observation remains a transaction-specific finding only.
