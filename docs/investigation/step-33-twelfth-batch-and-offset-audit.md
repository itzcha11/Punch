# Stage 33 – Twelfth buffer batch and refreshed combined offset audit

Date: 2026-12-17

## Batch 12 result

- GitHub Actions run: [Inspect HawkFi buffer transaction batch 12](https://github.com/itzcha11/Punch/actions/runs/50049887100)
- Run ID: 50049887100 – completed successfully
- Artifact: `hawkfi-buffer-transactions-batch12`
- Artifact ID: 17115435587
- Artifact SHA-256: `07b2622257e2d708f7d76e2b938353ebe1c150194e71f0675d3109c5169b0ba6`
- Page-two signature indexes: 676–695
- Transactions returned: 20/20
- Null transaction payloads: 0
- Loader `Write` instructions: 20
- Declared length and decoded payload length: 1,012 bytes for every write
- Write decoding errors: 0

Sorted decimal offsets:

`92,092; 158,884; 160,908; 225,676; 269,192; 343,068; 492,844; 527,252; 568,744; 647,680; 670,956; 730,664; 879,428; 978,604; 1,056,528; 1,121,296; 1,299,408; 1,325,720; 1,368,224; 1,597,948`

## Combined audit refresh

Re-downloaded and independently decoded all retained raw transaction artifacts from the earliest 20 page-two transactions through Batch 12.

- Transactions inspected: **230**
- Unique signatures: **230**
- Null transaction payloads: **0**
- Loader variant-1 Write instructions: **228**
- Each Write payload: 1,012 bytes
- Unique starting offsets: **228**
- Duplicate starting offsets: **0**
- Overlapping ranges: **0**
- Total recovered payload bytes: **230,736**
- Highest observed write end (exclusive): **1,895,476**
- Remaining gaps: **147**
- Missing bytes within the observed range: **1,664,740**
- Largest current gap: **81,972 bytes**, from offset 1,790,228 to 1,872,200.

There is one non-Write loader instruction in the inspected transaction set; it is not counted as a Write. No Write payload length mismatches were found.

The 20 new writes contribute exactly 20,240 additional bytes. They reduce missing byte coverage by 20,240 bytes. The number of separate gaps can increase when a new write splits an existing gap; this is not a regression.

## Scope and limitations

The scan now covers 230 of 906 signatures on page two, leaving 676 signatures in that page-two history uninspected, plus the separate first page. The observed high-water mark is not proof of full executable length. No complete executable can yet be claimed.

## Next step

Proceed with one more 20-transaction batch at page-two indexes 656–675, then independently decode and refresh the combined offset audit. Continue to avoid production attribution changes or wallet relabelling.
