# Stage 40 – Audit of high-confidence candidate validation methodology

Date: 2026-12-17

## Scope
Read-only review of:
- `scripts/investigation/validate_high_confidence.py`
- `scripts/investigation/validate_fee_wallet_and_labels.py`
- `scripts/trade-attribution.mjs`
- `scripts/evaluate-parsed-attribution.mjs`
- Existing 12,832-transaction candidate evaluation.

## Findings

1. The production-facing scanner selects a changed PUNCH owner only when that owner is also a transaction signer. This is narrower than the evidence available in the parsed candidate evaluation and can reject a wallet whose token account receives the PUNCH while a separate executor signs/pays.

2. The existing high-confidence validation script compares:
   - Candidate owner's pre/post PUNCH balance delta against the proposed buy/sell direction.
   - Parsed swap instruction labels against the proposed direction.
   - Candidate balance delta against parsed PUNCH transfer amounts.
   - Other changed owners against known program/PDA counterparties.
   - Protocol instruction families and candidate wallet evidence roles.

3. Important limitation: the current script treats absence of a buy/sell instruction label as label-compatible (`lab_ok = (not lab_dir) or lab_dir == {dirn}`). Therefore a passing aggregate count does not prove that the transaction was explicitly identified as a swap. Missing labels must remain a separate evidence grade, not be silently counted as agreement.

4. Transfer amount matching (`amt in tr or amt == sum(tr)`) is a useful consistency check, but it is not independent proof of economic trader identity. A transfer can be split, routed, or include pool/intermediary movements.

5. The fee-wallet/label script is focused on the 4K3a2uc wallet and is not a substitute for the requested mint-wide, stratified validation.

## Validation rule for the next stage

Keep distinct outcomes:
- Explicit instruction direction agrees with candidate owner delta.
- Explicit instruction direction conflicts with candidate owner delta.
- No explicit direction label; requires instruction/account-flow review.
- Multiple plausible owners or transfer authorities.
- Transfer/non-trade or protocol movement.
- Insufficient raw evidence.

Sample across protocol families (PumpSwap, HawkFi, Meteora and routed transactions), both buy and sell directions where available, and transactions with separate signers. Record false positives as well as unresolved cases. Do not extrapolate one wallet's result to the entire 1,122-candidate set.

## Safety
This stage changed no production code, wallet labels, live attribution data, or candidate decisions. It records limitations in the validation method only.
