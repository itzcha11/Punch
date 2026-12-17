# Stage 47 – Fresh instruction-path validation of routed-through participants

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope

Selected eligible zero-net routed-through candidates from the full saved 12,832-signature set, requiring the candidate wallet to be a signer, PUNCH transfer authority and owner of the relevant source/destination token accounts. Selected one available sample from each supported instruction-family bucket, then freshly fetched finalized Solana transaction data and mapped PUNCH transfer instructions to token-account owners.

Evidence: GitHub Actions run 50066995971, artifact `stage47-instruction-path-samples`.

## Coverage

- Eligible routed-through candidates: 6,350.
- Selected instruction-family buckets: 5.
- Fresh transaction retrievals: 5/5 successful.
- Missing transactions: 0.

Available buckets in this sample:
- Jupiter route
- Pump.fun-style buy/sell labels
- Buy-quote route
- Sell route
- Other routed swap

No eligible sample was selected for the limit-order, Dex-router or flash-route buckets under the strict signer + transfer-authority + zero-net filter. Those families remain to be sampled separately.

## Results

### 1. Buy route – wallet receives PUNCH then forwards it

Signature: `4YuNGwXmR8PZ...`

- Candidate wallet/signature: `FpEj6zGEnWdZED83ifuFzmu8rWmz4xwVTvLXVxRYfuT9`.
- Labels: `RouteV2`, `BuyExactQuoteInV2`, `Swap`.
- The pool owner `FnMR...` transfers 56,834,051,105 raw units to the candidate wallet's token account.
- The same amount is then transferred from that wallet-controlled account to `FSUX...`.
- The candidate wallet's net PUNCH delta is zero.

The route label and transfer path agree with a buy, even though a net-balance-only rule would not select the signer as the buyer.

### 2. Sell route – signer-authorised wallet forwards the PUNCH to the pool

Signature: `5BJsMptQaexn...`

- Candidate wallet: `F43ezMoA9DZHUpoGwkiqXPjPkdbC5Arc7SadQJZzNBz2`.
- Labels include `RouteWithAttestation`, `SellV3`, `SellV2`.
- The wallet-controlled account receives 51,906,659,124 raw units from `63fyth...`.
- It sends the same amount to the PumpSwap pool owner `FnMR...`.
- A separate 251,460,103 raw-unit transfer goes to another owner.

The wallet is a signer and transfer authority; the direction agrees with the sell instruction context.

### 3. Buy-quote route – same routed-through pattern

Signature: `3BzFbRS8xAWd...`

- Candidate wallet: `5wi3iu37tJv72n8Z8Xz8bnz9wvkSS16mM4SThKAh4wkn`.
- Labels: `BuyExactQuoteIn`, `Swap`.
- PUNCH moves from `FnMR...` to the wallet-controlled account, then onward to `FSUX...`, with the same 16,159,659,711 raw-unit amount.
- The wallet's net PUNCH delta is zero.

### 4. Sell route with multiple side recipients

Signature: `28pUMyQSKrdp...`

- Candidate wallet: `HDit5ykDkngcy194QnCk2yaEKCvpDMVQ15pevzhQ68C6`.
- Labels: `RouteWithAttestation`, `SellV2`.
- The wallet receives 350,802,015,429 raw units and forwards the same amount to `FnMR...`.
- Additional PUNCH movements go to other owners, so transaction-level owner deltas include several participants.

### 5. Second sell-route example through FSUX

Signature: `4ajTpcLqbV7u...`

- Candidate wallet: `FUEL3Te8gvaohxwQMapfMTeJVHh2z1BL9fvTCcHZeYEh`.
- Labels: `Swap`, `SellV2`.
- `FSUX...` transfers 116,471,921 raw units to the wallet-controlled account; the same amount then moves from that account to `FnMR...`.
- The wallet is a signer and transfer authority, with zero net PUNCH delta.

## Conclusions

1. The routed-through pattern is real and occurs on both buy- and sell-labelled routes.
2. In these five fresh samples, the candidate wallet is the signer and authority for the PUNCH token-account transfer that completes the route.
3. The exact PUNCH transfer path is more informative than the wallet's net balance delta: the wallet can have zero net change while acting as the route participant.
4. The transfer path must be interpreted with the matching buy/sell instruction. A transaction-wide label alone is not sufficient for every wallet or side transfer.
5. This small, selected sample demonstrates the pattern but does not establish mint-wide precision or justify automatic attribution yet.
6. No production data or attribution was changed; no universal 8% fee rule was introduced.

## Next stage

Stage 48 should expand this validation into a stratified, unbiased sample across the major unresolved route families and both directions, including cases without signer/authority overlap. It should measure false positives as well as true routed-through cases before any candidate rule is promoted.
