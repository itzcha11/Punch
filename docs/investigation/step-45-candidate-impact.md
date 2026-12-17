# Stage 45 – Corrected owner-delta impact on candidate evaluation

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope

Joined the Stage 44 corrected owner deltas to the existing candidate evaluation for all 12,832 unresolved signatures. The stage measures how the corrected balances affect the current candidate classifications; it does not promote new wallets or change production.

Evidence: GitHub Actions run 50066384928, artifact `stage45-candidate-impact`.

## Coverage

- 12,832 / 12,832 unresolved signatures matched.
- 12,832 per-account balance snapshots inspected.
- 0 missing candidate records for affected transactions.

## Results

Of the 243 transactions with incorrect stored owner deltas:

| Existing classification | Count |
|---|---:|
| Single-owner routed-through, no net delta | 223 |
| No on-curve owner, PUNCH ATA-only | 12 |
| No on-curve owner, signer-only | 5 |
| Ambiguous multiple non-zero owners | 1 |
| Ambiguous multiple signers, no owner | 1 |
| Single wallet opposite program/PDA | 1 |

Confidence of the affected existing evaluations:
- Low: 240
- Ambiguous: 2
- High: 1

Existing direction:
- Unknown: 242
- Buy: 1

The newly visible owner in 199 cases is `FSUXyUKbTJ4A5Ccz5M6Uo4J2myc3RsDKTPU9vZwyeXru`, already classified in the candidate evidence as a program/PDA counterparty. This is consistent with a multi-account intermediary rather than automatically revealing a new trader.

A separate flow check found 231 of the 243 affected transactions contain at least one owner with equal gross PUNCH incoming and outgoing transfers. This is a strong signal for temporary/routed-through token movement and explains why net balance alone can hide a participant.

## Representative case

Transaction:
`3huio3d7X2pUwvf9ddUJuwE1J5QGDm4JzNbvTEUBMqJPYutbbW7SX2BzW4jc3usbLQeoEseYd7FWHbg22AjKvG3B`

- The transaction labels include `Swap` and `SellV2`.
- A temporary PUNCH account owned by signer `7HneALaEoMeKRkfkEHrPykQzGzVUFyESK4ejbCoYHAWV` receives 44,159,625,736 raw units from the off-curve intermediary `FSUX...`.
- The same signer-authorised temporary account sends the same amount onward to the PumpSwap pool owner `FnMR...`.
- The user's net PUNCH delta is zero, despite the complete inbound/outbound route.

This is a concrete routed-through pattern worth validating across other transactions. It is not yet sufficient to apply a universal signer-plus-zero-delta rule: the actual transfer path and route semantics must agree.

## Conclusions

1. Corrected balance aggregation exposes intermediary/PDA movements previously omitted from owner-delta summaries.
2. Most affected evaluations were already low-confidence and unresolved; the correction does not suddenly validate 243 traders.
3. The 231 equal-in/equal-out signals reveal an important class of participants whose net PUNCH balance is zero because tokens pass through a temporary account within the same transaction.
4. A route-aware rule must evaluate the wallet's controlled token-account transfer path, signer/authority evidence and protocol instruction context together.
5. No production attribution or candidate evaluation was overwritten.

## Next stage

Stage 46 will quantify the equal-in/equal-out group across route labels and participant evidence, then select representative cases for independent instruction-level review. Buy and sell direction must be attached to the wallet's actual PUNCH transfer path, not inferred from a transaction-wide label alone.
