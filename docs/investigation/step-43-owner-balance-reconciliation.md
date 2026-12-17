# Stage 43 – Owner balance reconciliation

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope

Fresh finalized Helius `getTransaction(jsonParsed)` retrieval for the same four representative signatures used in Stages 41–42. This stage independently recomputed PUNCH owner deltas by summing every PUNCH token account belonging to each owner, rather than assuming one account per owner.

Evidence: GitHub Actions run 50065623279, artifact `stage43-owner-reconciliation`.

## Results

- 4/4 transactions retrieved successfully.
- 12 PUNCH transfer instructions inspected across the four transactions.
- No owner had multiple PUNCH token accounts in the pre- or post-balance snapshots of these four examples.
- Corrected owner-level deltas exactly matched the Stage 42 owner deltas in all four examples.
- No account-balance reconciliation mismatches were found.

## Interpretation

This confirms that the Stage 42 owner-delta calculations are correct for these four representative transactions. It does not prove that the one-account-per-owner assumption holds across the full 12,832-signature unresolved set. Stage 43 therefore does not validate that assumption mint-wide.

The per-account balance snapshots and transfer endpoints are retained in the artifact so later stages can audit account-level flows without relying on owner-level summaries alone.

## Conclusions

1. The two simple routed buys still show the final recipient owner distinct from the signer.
2. The two HawkFi examples still show that 4K3a2uc's positive PUNCH delta is a side-flow, not sufficient evidence that it was the economic buyer.
3. Owner-level balance reconciliation is internally consistent for this sample.
4. No attribution rule or production data was changed.

## Next stage

Stage 44 will run the same owner-balance aggregation audit over the full saved unresolved evidence set. It must report actual signature coverage, duplicate-owner account cases, missing balance snapshots and any disagreement with previously stored owner deltas. Incomplete coverage must not be presented as a mint-wide validation.
