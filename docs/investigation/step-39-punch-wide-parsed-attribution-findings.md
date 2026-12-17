# Stage 39 – PUNCH-wide parsed trade evidence and routed-wallet findings

Date: 2026-12-17

Branch: `investigate/full-unresolved-attribution`

## Scope

This is a read-only audit of existing investigation outputs. No production files, live data, wallet labels, or attribution totals were changed.

The purpose was to move from the HawkFi executable-recovery stream to the wider PUNCH mint-wide attribution problem, using the already captured parsed transaction evidence.

## Independently checked source coverage

The existing wallet-candidate evaluation records:

- 12,832 unresolved PUNCH swap signatures in scope.
- 12,832 parsed unresolved signatures available.
- 0 missing unresolved signatures.
- 899 unique PUNCH transfer authorities profiled.
- 2,096 account addresses classified using account information.

The separate rule-evaluation output uses a smaller/incomplete set of parsed batch files: 12,628 matched signatures and 204 missing. Do not confuse that older rule-evaluation coverage with the complete 12,832-signature wallet-candidate evaluation.

## Candidate evaluation results

Across all 12,832 parsed unresolved swaps:

| Classification | Transactions | Meaning |
|---|---:|---|
| Single wallet with opposite program/PDA counterparty | 1,122 | One on-curve PUNCH owner had a non-zero net PUNCH delta, with program/PDA counterparties |
| Single owner, routed through, no net delta | 6,350 | Owner appears in the route but has no net PUNCH balance change |
| Signer-only, no on-curve owner | 2,857 | Signers exist, but no economic owner can be established from PUNCH owner movements |
| ATA-only, no on-curve owner | 217 | ATA creation identifies a wallet, but owner movement does not independently establish the trader |
| Multiple signers, no owner | 2,250 | More than one possible signer; ambiguous |
| Multiple non-zero on-curve owner deltas | 36 | More than one plausible wallet owner; ambiguous |

Confidence totals: 1,122 high, 9,424 low, and 2,286 ambiguous.

The 1,122 high-confidence candidates are useful evidence, not a complete attribution solution. The other 11,710 transactions must not be force-labelled by guessing.

## Key finding: the HawkFi example is not a fee-payer or signer attribution problem alone

The candidate evaluation was checked against three exact transactions already in the evidence set.

### Buy: `51fJLSJfdmE3r4sH26cLF42e9ZNwmNvW9eQWDPCLNzg8KPUrdYAvSD9GBdoZgcZWM6ax71eizKqxwMcyeoCHZfkL`

- Transaction signers: `HAWK3BVnwptKRFYfVoVGhBc2TYxpyG9jmAbkHeW9tyKE` and `dche7M2764e8AxNihBdn7uffVzZvTBNeL8x4LZg5E2c`.
- Neither signer is the economic wallet.
- The PUNCH token account owner `4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh` receives a net 48,989,958 raw PUNCH.
- The transfer route also includes HawkFi and program-owned pool accounts.
- Candidate evaluation selects the wallet as a high-confidence PUNCH buy.

### Routed buy: `5tZVzVoNPJgqnBfTetVQxg1Cfi8y8ysVVZb7kruBgXrKtyvTdy2NFuNUxHdJTiz6yumVkKFA4D69gvTQfBKoxJsX`

- The same two non-user signers appear.
- The wallet `4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh` receives 334,927,859 raw PUNCH.
- HawkFi and pool/PDA accounts carry the other route movements.
- Candidate evaluation again selects the wallet as a high-confidence PUNCH buy.

This is an important warning about direction: the transaction includes a `SellV2` instruction label, but the identified wallet's net PUNCH movement is positive. A generic DEX instruction name must not automatically be treated as the buy/sell direction for PUNCH. Direction needs to be derived from the PUNCH-side economic flow and validated against the route.

### Unresolved routed transaction: `5JLKqbyk7H27TXCe3UYKXiJYn3TdLngNDnRpFVHG8hXd78v2ZYGHfEifyBwrG8eZgzgzZ32kVPJkhYQhtLbKPXb5`

- The evidence contains two non-user signers and a routed transfer through HawkFi and pool accounts.
- There is no non-zero on-curve PUNCH owner delta that uniquely identifies the wallet.
- The candidate evaluation correctly leaves it ambiguous rather than assigning one of the signers.

## What this means for the PUNCH-wide fix

1. The production `scripts/update.mjs` fee-payer method is unsafe as a universal trader identifier.
2. Replacing fee payer with the first signer is also unsafe: the HawkFi examples show the user wallet is not among the transaction signers.
3. A unique non-zero on-curve PUNCH owner delta, supported by transfer edges and identified program/PDA counterparties, is a promising high-confidence pattern.
4. It cannot solve all routes: 6,350 cases have a single owner but no net delta, and thousands more lack a unique owner. These need separate evidence such as transaction account ownership, ATA creation context, inner instructions, route program semantics, and potentially the executable investigation.
5. DEX instruction labels alone are not reliable proof of PUNCH direction. The PUNCH-side transfer flow must be examined.
6. The candidate evaluator is a research classifier, not a production-ready replacement. Its high-confidence subset still needs independent spot checks and edge-case tests before any production change.

## Next small step

Build a focused validation set from multiple route families (HawkFi, PumpSwap, Pump.fun, Meteora and other observed programs). For each sample, compare:
- actual PUNCH owner balance changes;
- pre/post token-account ownership;
- PUNCH transfer edges and authorities;
- transaction signers and fee payer;
- program/PDA counterparties;
- DEX instruction labels versus actual PUNCH flow direction.

The next deliverable should quantify precision and unresolved rates by route family. Do not change production attribution until that test passes.

## Safety boundary

No production attribution code, deployed site, live data, or wallet labels were modified in this stage.
