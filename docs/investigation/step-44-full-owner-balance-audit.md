# Stage 44 – Full unresolved owner-balance audit

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope and coverage

Audited the complete saved unresolved population by joining the unresolved signature manifest, the stratified parsed diagnostics and every saved parsed batch file. Recomputed each owner's PUNCH balance with integer-safe arithmetic by summing all PUNCH token accounts for that owner before calculating the pre/post delta.

Evidence: GitHub Actions run 50065944587, artifact `stage44-full-owner-audit`.

## Coverage

- Expected unresolved signatures: 12,832.
- Parsed unique signatures matched: 12,832.
- Missing signatures: 0.
- Extra parsed signatures: 0.
- Transactions with complete per-account pre/post balance snapshots: 12,832.
- Missing balance snapshots: 0.

Coverage is complete for the saved unresolved evidence set.

## Findings

- 354 transactions contain more than one PUNCH token account for the same owner.
- 243 transactions have stored owner deltas that differ from a recomputation across all of that owner's token accounts.
- All 243 mismatches occur within the 354 duplicate-owner-account transactions.
- 222 mismatches change the set of owners with non-zero deltas; 21 retain the same owner set but have a different delta amount.
- The repeated-account pattern is overwhelmingly associated with off-curve address `FSUXyUKbTJ4A5Ccz5M6Uo4J2myc3RsDKTPU9vZwyeXru` (704 pre/post owner-account occurrences across the duplicate cases).

Example: transaction `3huio3d7X2pUwvf9ddUJuwE1J5QGDm4JzNbvTEUBMqJPYutbbW7SX2BzW4jc3usbLQeoEseYd7FWHbg22AjKvG3B` contains two PUNCH token accounts owned by FSUX. One account is unchanged and the other decreases by 44,159,625,736 raw units. The stored owner delta omitted the FSUX decrease because the per-owner account aggregation was not consistently applied in the saved parsed result.

## Why this matters

The previous owner-delta records are incomplete for a measurable subset of the unresolved population. This can hide an intermediary/PDA's PUNCH movement and can distort the set of changed owners used by downstream candidate evaluation.

This does **not** mean 243 trader wallets have been identified. The repeated owner is often an off-curve intermediary, and correcting its balance does not by itself establish the economic trader. The transfer path, wallet-side gross incoming/outgoing, route instruction and protocol semantics still need to be reconciled.

## Production status

No production code, live wallet balances, labels, rewards or attribution records were changed. The candidate evaluator has not been replaced by this audit.

## Next stage

Stage 45 will quantify how the 243 corrected-delta cases interact with existing candidate classifications and transfer-authority paths. It will distinguish newly visible program/PDA movements from user-side routed-through movements, and will not promote a candidate solely because a corrected owner delta appears.
