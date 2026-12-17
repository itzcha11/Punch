# Stage 48 – Stratified route validation across unresolved classifications

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope and coverage

Selected a deterministic stratified sample across the existing candidate classifications, instruction families and both buy/sell instruction-label groups. Each selected transaction was freshly retrieved from finalized Solana data. The audit retained token-account owners, PUNCH transfers, authorities, outer/inner instruction indexes and execution logs.

Evidence: GitHub Actions run 50067300997, artifact `stage48-stratified-route-validation`.

- Available classification/family/direction buckets: 47.
- Selected: 36.
- Freshly retrieved: 36/36.
- Missing: 0.
- Direction-label split: 18 buy-labelled, 18 sell-labelled.
- Route-family coverage: Jupiter route 9; quote-swap route 7; other 7; Pump.fun-style 5; limit-order 4; Dex-router 3; flash-route 1.
- Candidate-classification coverage: 2 ambiguous multiple non-zero owners; 9 ambiguous multiple signers/no owner; 9 no on-curve owner/ATA-only; 11 no on-curve owner/signer-only; 5 routed-through/no-net-delta.

## Findings

1. The unresolved population is not one uniform route shape. The sample includes single transfer edges, multi-hop transfer chains, multiple on-curve owner deltas, multiple signers, ATA-only evidence and signer-only evidence.
2. Several examples show the transaction label and net owner deltas agreeing on buy/sell, but the selected candidate wallet is not necessarily the signer or the changed owner.
3. At least one Dex-router sample has a `SellV2` label while the PUNCH owner deltas show the pool decreasing and a different owner increasing. The candidate remains ambiguous; the label cannot be treated as decisive.
4. Some PUNCH transfer endpoints have no owner in pre/post token-balance metadata. These are likely transient token accounts created and closed inside the transaction. Their owner can sometimes be recovered from `InitializeAccount`, `InitializeAccount2`, `InitializeAccount3` or associated-token-account creation instructions.
5. A transfer edge with an unresolved endpoint must not be treated as proof that the signer or nearest on-curve owner is the trader.

## Conclusions

- The stratified sample supports the need for instruction-aware attribution across different route families.
- Existing candidate classifications remain appropriately unresolved for the ambiguous samples.
- The current balance-only owner map is incomplete for transient token accounts, even when the transaction's full inner instruction trace is available.
- No production code, wallet labels, rewards, live balances or attribution figures were changed.

## Next stage

Stage 49 will enrich token-account ownership from account-initialization instructions as well as pre/post balances, then re-run the same stratified sample. It will report how many previously unknown transfer endpoints become attributable to a wallet or PDA, and flag any conflicting ownership evidence.
