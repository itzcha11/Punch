# Stage 32 – Full retained-artifact offset audit and count correction

Date: 2026-12-17

## Scope and reproducibility

I downloaded and independently decoded every currently retained raw transaction artifact for the oldest-to-newer scan of page two:

- Earliest page-two sample: 20 transactions
- Batch 2: 10 transactions
- Batches 3–11: 9 batches × 20 transactions
- Total raw transaction payloads: **210**
- Unique transaction signatures: **210**
- Null transaction payloads: **0**

The artifacts cover page-two signature indexes 696–905 inclusive. The next uninspected region is indexes 0–695 (696 signatures).

Artifacts checked:

- `hawkfi-buffer-earliest-transactions` (20)
- `hawkfi-buffer-transactions-batch2` (10)
- `hawkfi-buffer-transactions-batch3` through `batch11` (20 each)

## Correction to Stage 30

Stage 30 described the preceding sample as 200 transaction payloads. Recounting the underlying retained artifacts shows that the sample before Batch 11 contained **190**, not 200, transaction payloads: 20 earliest + 10 in Batch 2 + 7 batches of 20 from Batches 3–10. Its reported 188 decoded writes and 112 gaps are consistent with that 190-payload sample. This report corrects the transaction count; it does not invalidate the decoded write data.

## Combined independent decode

Across all 210 transaction payloads:

- Upgradeable BPF Loader variant-1 `Write` instructions: **208**
- Every instruction declared 1,012 bytes and decoded to exactly 1,012 bytes.
- Decode errors: **0**
- Unique starting offsets: **208**
- Duplicate starting offsets: **0**
- Overlapping ranges: **0**
- Lowest observed offset: **0**
- Highest observed write end (exclusive): **1,895,476**
- Total observed payload bytes: **210,496**

## Coverage after Batch 11

After sorting all 208 write ranges by byte offset:

- Remaining gaps: **130**
- Combined missing bytes between offset 0 and 1,895,476: **1,684,980**
- Largest individual gap: **91,080 bytes**, from offset 274,252 to 365,332.
- No observed write ranges overlap.

The observed writes still do **not** form a contiguous executable image. Batch 11 adds 20,240 payload bytes relative to the Stage 30 sample, reducing total missing coverage by exactly 20,240 bytes. The number of separate gaps increases because new writes split some larger gaps into smaller ones.

The 1,895,476-byte high-water mark is an observed write boundary, not proof of the program's full length. FireWatch metadata previously reported an observed extent of 1,924,096 bytes while leaving the actual program length unknown.

## Interpretation and next step

The scan has covered 210 of the 906 signatures in page two (about 23.2%). There are 696 page-two signatures not yet inspected, in addition to the separate first-page history. The remaining gaps may be filled by those uninspected transactions; they must not be assumed to be zero-filled.

Next, continue with one bounded 20-transaction batch from page-two indexes 676–695, decode it, and update the gap audit. Do not attempt to assemble or label a complete executable until the full relevant write history is recovered and independently validated.

No production attribution logic, wallet labels, or production data were changed.
