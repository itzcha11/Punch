# Stage 3 – Step 9: Exact-source instruction discriminator and recipient-account comparison

## Scope

Compared only the raw CPI records for:
- `5K85Pj6d...` (the no-recipient-credit counterexample).
- `51fJLSJf...` (the 48.989958 PUNCH recipient-credit transaction).

Raw evidence: preserved artifacts `three-transaction-raw-cpi` and `fourth-hawkfi-raw-cpi`. No new chain scan or production changes.

## 1. Same HawkFi instruction discriminator

Both transactions contain a HawkFi top-level instruction whose first eight decoded bytes are:

`51a9ddde18ccc74b`

This is the raw instruction discriminator. Without a verified HawkFi IDL/source mapping, this report does not independently assert a semantic instruction name for that discriminator.

- Counterexample `5K85Pj...`: top-level instruction index 2, 81 bytes of instruction data.
- Recipient-credit transaction `51fJLS...`: top-level instruction index 3, 82 bytes of instruction data.

The raw instruction data and account lists are not identical. The fact that the discriminator matches does not mean the instructions have identical parameters or account roles.

## 2. Recipient token account is present only in the paying instruction's account list

The recipient's PUNCH token account is:

`8r1BK1gE7tKXKizvJ6pcq2xU76CMFgB5vpfFzKyMzWmX`

In `51fJLS...`, the HawkFi instruction at top-level index 3 explicitly includes this token account among its accounts. The corresponding inner Token-2022 `TransferChecked` (instruction discriminator byte 12) is:
- source: `8JDL...` (owned by `7EHKrj...`)
- mint: PUNCH
- destination: `8r1BK...` (owned by `4K3a2uc...`)
- authority: `HjbQfd...`
- amount: 48,989,958 raw units = **48.989958 PUNCH**
- decimals: 6

In the `5K85Pj...` counterexample, the HawkFi instruction with the same eight-byte discriminator does not include `8r1BK...` in its account list. Its associated inner Token-2022 transfers do not credit that recipient account. The inspected transfer routed the PUNCH amount to the PumpSwap pool; other transfers involving the HawkFi PDA include zero-amount instructions, not a positive transfer to `4K3a2uc...`.

## 3. What this narrows down

The most useful observed distinction is not simply the HawkFi instruction discriminator: both cases share it. The paying case supplies the recipient's token account as an explicit account to that instruction, and its CPI trace contains a positive Token-2022 transfer to that account. The counterexample does not supply that recipient token account to the corresponding HawkFi instruction and has no positive PUNCH transfer to it.

This is consistent with the HawkFi instruction being parameterised by an optional/selected profit-share destination account. It does not yet prove how the program chooses that destination, what the configured percentage is, or who controls the configuration.

## 4. Limits and next evidence needed

- The discriminator-to-name mapping needs a verified HawkFi IDL or program source; do not treat a name inferred from third-party labels as confirmed.
- The two transactions do not establish whether the destination was selected by a user, stored in program state, derived from another account, or supplied by an upstream integration.
- The 48.989958 PUNCH amount cannot be assigned a fee percentage without identifying the exact base amount used by the program.

Next narrow check: obtain the verified HawkFi interface/source (or an independently verified IDL) and decode the 8-byte discriminator and instruction arguments. Then inspect only the state/account fields that identify the profit-share recipient and amount calculation.

## Safety record

Investigation documentation only. No production attribution logic, wallet labels, or production data changed.
