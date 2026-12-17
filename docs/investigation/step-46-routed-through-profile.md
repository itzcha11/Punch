# Stage 46 – Full-population routed-through participant profile

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope and coverage

Profiled all 12,832 unresolved transactions by summing gross incoming and outgoing PUNCH transfer amounts per token-account owner, then cross-referencing the saved participant evidence, signer/authority status, ATA evidence, program/PDA counterparties and swap instruction labels.

Evidence: GitHub Actions run 50066707121, artifact `stage46-routed-through-profile`.

Coverage:
- Parsed transactions: 12,832 / 12,832.
- Candidate records: 12,832 / 12,832.
- Missing parsed records: 0.
- Missing candidate records: 0.

## Results

- 7,539 transactions contain at least one owner with equal gross PUNCH inflow and outflow.
- 7,569 equal-flow owner instances were identified.
- 6,976 of those owner instances are also transaction signers and PUNCH transfer authorities.
- 1,156 have ATA-create evidence.
- 7,546 have a transfer edge connecting them to a known program/PDA counterparty.

Existing candidate classifications among the equal-flow transactions:
- 6,350 single-owner routed-through with no net delta.
- 792 single-wallet opposite program/PDA.
- 344 no-on-curve-owner, signer-only.
- 36 ambiguous multiple non-zero on-curve owners.
- 16 ambiguous multiple signers with no owner.
- 1 no-on-curve-owner, PUNCH ATA-only.

Transaction-wide instruction labels across this set include 3,669 buy-labelled, 3,294 sell-labelled, 504 with no directional label and 72 mixed-label transactions. These labels are context only; they do not automatically assign direction to every owner in the transaction.

## Interpretation

The unresolved population contains a very large routed-through class. Some wallets have zero net PUNCH delta because PUNCH enters and leaves a temporary token account within one transaction. In many cases, the wallet is both a signer and transfer authority, which is stronger evidence than a fee payer or transaction-wide swap label alone.

However, equal gross flow can also describe a router, PDA or intermediary. The evidence must be attached to the actual token-account owner and instruction path. Do not attribute every equal-flow owner as a trader.

## Next stage

Stage 47 will freshly retrieve a stratified sample of routed-through transactions across different instruction families. For each sample it will align the exact PUNCH transfer edges with the outer/inner instruction invocation logs and verify whether the signer-authorised wallet is the participant passing PUNCH to or from the pool. Direction remains transaction- and path-specific.
