# Stage 18 – HawkFi upgrade buffer transaction history

## Objective

Test whether the temporary upgrade buffer used for the HawkFi program upgrade can provide a no-paid-plan route to recover historical executable bytes.

Buffer:
- `GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd`

Known upgrade transaction:
- Signature: `Pjq62a61mtVnAFE6kTtT4FL4yLqwwT1qF4SGFEj2aQC7rJZs7kz5GMeTCsuKAbx5D3VWZkvFKqsp2YFmkJtcv3T`
- Slot: `475826552`

## Result

A read-only Helius `getSignaturesForAddress` request successfully returned the first 1,000 signatures associated with the buffer.

Confirmed:
- The known upgrade transaction is present in the returned history.
- It is finalized and has no transaction error.
- The first page contains 1,000 signatures.
- The oldest signature on this page is at slot `475411773`.
- The newest is the known upgrade at slot `475826552`.
- Because the API returned the full 1,000-item page, pagination is required before treating this as complete history.

The successful GitHub Actions workflow produced artifact `hawkfi-buffer-signatures`. The artifact contains the signature list and summary metadata.

## What this proves and does not prove

This proves that Helius can expose transaction signatures touching the buffer using the existing configured Helius API key, without requiring Alchemy's paid historical-account feature.

It does not yet prove that the buffer's creation transaction or all write transactions have been located. It also does not recover any executable bytes yet. The signature list alone contains no transaction instruction payloads.

## Next small step

Continue pagination using the oldest returned signature as `before`, in bounded pages. Identify the buffer creation and write transactions, then inspect a small sample of their transaction instructions to determine whether the executable data can be reconstructed. Preserve transaction signatures, slots, and raw instruction data as evidence. Do not modify production logic.

## Workflow evidence

- Workflow: `Inspect HawkFi upgrade buffer history`
- Successful run: https://github.com/itzcha11/Punch/actions/runs/50041652928
- Second triggered run: https://github.com/itzcha11/Punch/actions/runs/50041659367
- Artifact: `hawkfi-buffer-signatures`
- Artifact ID: `17110120936`

## Alchemy result retained separately

Alchemy historical `getAccountInfo` at slot `480376763` was rejected by the Free plan with explicit message that historical slot params require Pay As You Go or Enterprise. No upgrade or payment was made.
