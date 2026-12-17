# Stage 49 – Transient token-account owner enrichment

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope and coverage

Re-ran the same 36 stratified Stage 48 samples from finalized transaction data. Token-account owners were resolved using:
1. pre/post PUNCH token-balance metadata;
2. PUNCH-mint associated-token-account creation instructions;
3. PUNCH-mint `InitializeAccount`, `InitializeAccount2` and `InitializeAccount3` instructions.

Pre/post balance owner data took precedence; conflicting evidence was retained rather than silently overwritten.

Evidence: GitHub Actions run 50067679397, artifact `stage49-transient-owner-enrichment`.

## Results

- 36/36 transactions retrieved.
- 80 PUNCH transfer edges inspected.
- 20 unique transient PUNCH token accounts were resolved from initialization instructions.
- 24 transfer endpoints that would not have been resolved by pre/post balance metadata alone were resolved from initialization instructions.
- 0 unresolved transfer endpoints remained after enrichment.
- 0 ownership conflicts were found.
- Coverage retained 18 buy-labelled and 18 sell-labelled transactions across the same seven route-family buckets.

## Interpretation

Pre/post balance metadata is not a complete owner map for accounts created and closed inside the same transaction. The account-initialization instructions provide the missing token-account owner for these transient accounts.

This matters because a transfer path can otherwise appear to begin or end at an unknown address, causing the attribution logic to stop before it reaches the wallet or program/PDA that actually controls the account.

The enrichment does not itself decide who the economic trader is. It makes the transfer graph complete enough to evaluate that question.

## Conclusions

1. A transfer-edge attribution engine must combine balance metadata with token-account initialization instructions.
2. Unknown account owner must remain an explicit unresolved state when neither source identifies it.
3. No candidate was automatically promoted by this stage, and no production data was changed.

## Next stage

Stage 50 will apply the same owner-resolution process offline to all 12,832 saved unresolved transactions, quantify newly resolved transfer endpoints and produce a full-population owner-aware transfer graph. This is required before changing the candidate evaluator.
