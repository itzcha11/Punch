# Stage 38 – PUNCH-wide trade attribution logic audit

Date: 2026-12-17

## Scope checked

Compared `scripts/update.mjs` on the investigation branch with the same file on `main`. Both are 54,311 characters and contain the same two `feePayer` references in the swap-attribution path.

This is not a single-wallet-only code path. The updater queries PUNCH-mint transactions using `/addresses/{MINT}/transactions?type=SWAP`, paginates the mint-wide swap history, and applies the attribution function to every returned transaction since launch.

## Confirmed production-code behaviour

In section 4, `applyTx(tx)` sets:

```js
const trader = tx.feePayer;
```

It then sums PUNCH token transfers where that fee payer is the transfer sender or recipient, and records the resulting net amount against that same address. The one-time `backfillTradeHistory()` repeats the same fee-payer-based calculation.

Consequently, the production logic can misattribute a trade when the transaction fee payer is a relayer, bot executor, service wallet, or other account that is not the economic trader. It can also miss a trader when the trader is not the fee payer. The mint-wide scope means this risk can affect many wallets, not just the example wallet used in the HawkFi case study.

## What the current logic does not prove

- A fee payer is not necessarily the trader.
- A PUNCH token transfer in a transaction classified as `SWAP` is not by itself proof of an economic buy or sell.
- A transaction can contain multiple PUNCH movements, including pool, intermediary, fee, and user-account movements.
- The newer mint-wide parsed-event scan in later sections is used for holding/flow accounting and reconciliation; it does not replace the fee-payer-based swap attribution in section 4.
- The conservative signer-and-owner-balance candidate in `scripts/trade-attribution.mjs` is an investigation heuristic, not a validated universal solution. It can leave routed transactions unresolved and must not be promoted as-is.

## Safe next investigation

Build a representative, transaction-level validation set across the mint-wide swap history, not just one wallet. For each transaction, retain raw message account keys/signers, pre/post PUNCH token balances, token transfer details, instruction and inner-instruction traces, and fee payer. Compare candidate trader identification against those independent signals.

Classify each transaction as confirmed buy, confirmed sell, transfer/non-trade, protocol or pool movement, or unresolved. Measure coverage and false-attribution risk before changing production logic.

No production code, wallet labels, or live attribution data were changed in this stage.
