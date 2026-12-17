# Stage 30 – Consolidated HawkFi buffer write-offset audit

Date: 2026-12-17

## Scope and source artifacts

Independently decoded the raw transaction artifacts for the first 200 transactions in the oldest-to-newer page-two scan:

- Stage 20 initial sample: 20 transactions
- Batches 2–10: 10 + 20 + 20 + 20 + 20 + 20 + 20 + 20 + 20 transactions
- Total transaction payloads checked: 200
- Null transaction payloads: 0
- Raw artifacts were downloaded from GitHub Actions and decoded locally. The loader instruction data is base58 in the JSON transaction payloads.

## Decoding result

- Confirmed Upgradeable BPF Loader variant-1 Write instructions: **188**
- Every write declares 1,012 bytes and contains exactly 1,012 payload bytes.
- Unique starting offsets: **188**
- Duplicate starting offsets: **0**
- Overlapping ranges: **0**
- Lowest observed offset: **0**
- Highest observed write end (exclusive): **1,895,476**
- Total observed payload bytes: **190,256**

## Coverage audit

Sorting all observed ranges by byte offset reveals:

- **112 gaps** between observed write ranges.
- Combined missing span between the lowest and highest observed boundaries: **1,705,220 bytes**.
- Largest individual gap: 91,080 bytes, from offset 274,252 to 365,332.
- The observed writes therefore do **not** yet form a contiguous executable image.

This is an important negative result. The 188 writes are genuine decoded payloads, but the available sample is not enough to reconstruct a complete binary. The gaps may be filled by transactions not yet fetched from the remaining buffer history; we must not assume they are zero-filled or treat them as absent from the original program.

## Interpretation

The first 200 inspected transactions cover only the oldest portion of the 906-signature second page. There are still later transactions in that page to inspect. The offset gaps are therefore evidence of incomplete retrieval so far, not proof that the original buffer itself had holes.

The earlier FireWatch metadata reported an observed program-byte extent of 1,924,096 bytes, while explicitly leaving the actual program length unknown. The highest write end found in this audit (1,895,476) is below that observed extent and does not establish the executable's final length.

## Next step

Continue with one more 20-transaction batch (the next 20 transactions after the 200 already inspected). Decode its writes and compare the new ranges against the current gap list. This will show whether the remaining history is filling the missing regions.

No production attribution logic, wallet labels, or production data were changed.
