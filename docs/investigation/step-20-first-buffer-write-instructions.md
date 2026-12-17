# Stage 20 – First confirmed upgrade-buffer write instructions

## Result

The first bounded transaction-payload inspection fetched the 20 oldest transactions from the completed buffer history. All 20 transaction payloads were returned successfully by Helius.

Among them:
- 19 transactions contain one instruction targeting Solana's Upgradeable BPF Loader.
- Decoding the instruction data shows the loader instruction variant is `Write` (little-endian enum value `1`).
- Each of these 19 write payloads contains a 1,012-byte data chunk.
- The offsets are not in transaction/signature order, so reconstruction must sort by the decoded byte offset rather than history order.
- The oldest transaction also contains a System Program create-account instruction and a loader instruction with the buffer account, consistent with buffer setup. This is not yet a complete account-initialization audit.

Observed write offsets in this sample:
`0, 1012, 2024, 3036, 4048, 5060, 6072, 7084, 8096, 9108, 10120, 11132, 12144, 13156, 14168, 15180, 16192, 18216, 20240`.

The gap between offsets 16,192 and 18,216, and the later 20,240 offset, shows why the full set must be inventoried before making any completeness claim. These are only the 19 writes in the earliest 20-transaction sample.

## Significance

This is the first direct evidence that the buffer's historical transaction stream contains the actual loader `Write` instructions and their payload bytes. It provides a plausible reconstruction route that does not depend on paid historical-account RPC access.

## Limits

No executable has been assembled. No SHA-256 comparison has been performed. The sample does not establish complete byte coverage, final ELF length, or whether all relevant writes are retrievable.

## Evidence

- Workflow: https://github.com/itzcha11/Punch/actions/runs/50042181985
- Artifact ID: `17109591870`
- Artifact: `hawkfi-buffer-earliest-transactions`

## Next step

Fetch the remaining transaction payloads in small, bounded batches and extract every successful loader `Write` instruction's offset and data. Then check overlap, gaps, and total extent before assembling any binary.
