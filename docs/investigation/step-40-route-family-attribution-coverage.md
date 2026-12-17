# Stage 40 – Route-family coverage of PUNCH wallet candidates

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Purpose

Stratify the existing 12,832-signature wallet-candidate evaluation by identified program/PDA counterparty. This is a dataset-level coverage audit, not an independent replay of every transaction. A transaction can involve multiple route programs, so family totals overlap and must not be added together.

No production code or live attribution data was changed.

## Results by observed route family

| Route family | Transactions tagged | High-confidence candidates | Low-confidence | Ambiguous |
|---|---:|---:|---:|---:|
| PumpSwap AMM | 12,172 | 956 | 8,935 | 2,281 |
| Meteora DLMM | 2,477 | 366 | 1,959 | 152 |
| Pump.fun bonding curve | 2,096 | 1 | 1,396 | 699 |
| Orca Whirlpools | 552 | 17 | 535 | 0 |
| HawkFi | 437 | 291 | 1 | 145 |

These figures are overlapping program tags, not unique transaction totals.

## Interpretation

- HawkFi has a strong identifiable subset: 291 of 437 tagged transactions meet the current high-confidence rule. The remaining 145 are ambiguous. This is consistent with HawkFi routing exposing some user-owned PUNCH balance movement while other transactions do not expose a unique user owner.
- PumpSwap and Meteora have hundreds of high-confidence examples, but most tagged transactions remain low-confidence or ambiguous under the current conservative rule.
- Pump.fun is a major gap: only one of 2,096 tagged transactions currently meets the high-confidence rule. The current rule should not be treated as validated for Pump.fun.
- Orca has only 17 high-confidence examples in this evaluation. That is too small to claim broad route-family coverage.
- The same transaction can be tagged to several families, particularly multi-hop paths. Per-family counts therefore measure exposure to a program, not independent unique samples.

## Representative signatures surfaced by the stratification

- HawkFi / Meteora / PumpSwap multi-hop: `W2n61J7KvfiEtG2zt81MWGCLzaRYzK1h5vmLW6NLpi7wzYsJzyngYDykDmJccKj34TMSGxQoiCQ15eAR1Rof4N8`
- PumpSwap: `5UXXbvgf1GubbAbSZdJwL7Q6xgAGcYebXSxmm1GHir7eoARKeuZ1xnRZz2Q9Xs5Xok2etGMyneyBB22VpNNW6BrN`
- Pump.fun: `3BmLbFTXdcfUZKakfS8zDr3wTcyhDVXyxXPcE6Q1xF3YhzkKcASy9naYjPcj3eM65G6fRzQdWHKher8FqqP3DNFi`
- Orca: `5fnB73k31C9WmKDc6bRaWFqoUyrpDTEr3g87NwyMZ6ukNe6dGX31uPP1kMBgGZHNnmRhHp9Je1uFj67Ug6btRFmh`

These are candidate-evaluation examples, not yet independently revalidated raw-transaction test fixtures.

## Next validation priority

1. Start with the 291 high-confidence HawkFi cases and independently replay a small sample against raw transaction metadata and transfer edges.
2. Test PumpSwap and Meteora samples separately, including buys and sells and cases with multiple owner movements.
3. Investigate Pump.fun separately before attempting to apply the current candidate rule there.
4. Preserve the 6,350 single-owner/no-net-delta cases and all ambiguous cases as unresolved until an additional signal is demonstrated.

The next implementation should be based on measured precision by route family, not on a global rule that appears to work for only one route family.

## Safety boundary

This report only records analysis of existing investigation artifacts. Production attribution, the deployed site, live data, and wallet labels remain unchanged.
