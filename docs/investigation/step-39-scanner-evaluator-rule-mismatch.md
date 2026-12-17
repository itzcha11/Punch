# Stage 39 – Candidate evaluator versus scanner rule mismatch

Date: 2026-12-17

## Scope
Compared `scripts/trade-attribution.mjs` with the existing `trade-attribution-wallet-candidate-evaluation.json` and `scripts/evaluate-parsed-attribution.mjs` on `investigate/full-unresolved-attribution`.

## Confirmed mismatch
The scanner selects a trader only when exactly one changed PUNCH owner is also a transaction signer:

```js
const traderChanges = changedOwners.filter(item => signers.has(item.wallet));
if (traderChanges.length !== 1) unresolved;
```

The candidate evaluator uses different evidence. It can identify a wallet through PUNCH token-account ownership and ATA creation evidence, while separately retaining the transaction signer. This matters because a wallet that owns the destination token account does not necessarily sign the transaction itself; a relayer or executor can submit/pay for the transaction.

## Concrete transaction example
Signature: `3BmLbFTXdcfUZKakfS8zDr3wTcyhDVXyxXPcE6Q1xF3YhzkKcASy9naYjPcj3eM65G6fRzQdWHKher8FqqP3DNFi`

The stored candidate evaluation records:
- Changed PUNCH owner: `72HybDxrH1Wafz1wcdUVn2xrmk9S6syLd5kUh8xRbW4t`
- Signer: `FSYnDA1MW6GjJhRYGBsPgRCfdSWRmU6N144Apw5J5Xwi`
- ATA wallets include both addresses.
- The changed owner's PUNCH delta is positive: `6185623259987` raw units.
- The transfer path ends at the changed owner's token account.
- The evaluator classifies it as `single-wallet-opposite-program-or-pda`, high confidence, suggested wallet = the changed owner.

The current scanner's signer-owner intersection would not select `72HybD...` because that wallet is not in the signer set. It would classify the transaction as unresolved.

## PUNCH-wide impact indicated by existing evidence
The candidate evaluation covers 12,832 parsed unresolved transactions and records:
- 1,122 high-confidence single-owner / program-or-PDA-counterparty candidates with non-zero PUNCH owner delta.
- 0 signer-evidence transactions in that high-confidence class.
- 843 transactions with ATA wallet evidence overall.
- 2,857 signer-only cases and 6,350 routed/no-net-delta cases remain separate categories.

These counts are evidence from the saved evaluation, not proof that every candidate is a genuine economic trader. In particular, the 1,122 candidates still require independent validation before any production attribution change.

## Conclusion
The current `trade-attribution.mjs` signer-owner rule is not a valid implementation of the previously evaluated owner/ATA candidate rule. It can discard legitimate wallet candidates when the transaction is submitted by a separate signer or executor. Do not treat its attributed count as a measure of evaluator coverage, and do not promote the scanner's current rule to production.

## Next small validation
Use a small stratified sample from the 1,122 high-confidence candidates and inspect raw pre/post token balances, ATA creation, transfer source/destination owners, signer, fee payer, and swap instruction traces. Include both buys and sells and multiple protocols. Record false positives and unresolved cases before designing a replacement rule.

No production code, wallet labels, or live attribution data were changed in this stage.
