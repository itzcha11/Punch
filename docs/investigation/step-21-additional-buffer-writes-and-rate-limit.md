# Stage 21 – Additional HawkFi buffer writes and provider throttling

## Result

A second bounded payload batch successfully fetched 10 additional transactions from the completed page-2 signature history.

All 10 transactions contain successful Upgradeable BPF Loader `Write` instructions:
- Instruction variant: `1` (`Write`)
- Chunk data length: `1,012` bytes each
- Decoded offsets: `17,204`, `19,228`, `21,252`, `22,264`, `23,276`, `24,288`, `25,300`, `26,312`, `27,324`, `29,348`

Together with Stage 20, 29 write instructions have now been directly inspected. Their offsets are not chronological; they must be sorted by offset during reconstruction.

## Provider throttling

An initial 50-transaction request failed because Helius returned HTTP 429 (Too Many Requests). This was a provider rate-limit response, not a transaction parsing or repository error.

The inspection script was reduced to a 10-transaction batch and given bounded retry/backoff for HTTP 429/503. The revised run succeeded and produced the raw transaction artifact.

## Evidence

- Successful run: https://github.com/itzcha11/Punch/actions/runs/50042550514
- Artifact ID: `17108958568`
- Artifact: `hawkfi-buffer-transactions-batch2`
- Revised script commit: `798a30c32b18909424f6346776d898410890cdb4`

## Limits

No binary has been assembled. No complete write inventory, gap/overlap check, ELF validation, or hash comparison has been completed.

## Next step

Continue transaction retrieval with rate-aware pacing, then aggregate all decoded write offsets and byte payloads. Do not make a completeness claim until every transaction in the relevant history has been classified.
