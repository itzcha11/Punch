# Stage 34 – Thirteenth buffer batch and refreshed combined offset audit

Date: 2026-12-17

## Batch 13 result

- GitHub Actions run: [Inspect HawkFi buffer transaction batch 13](https://github.com/itzcha11/Punch/actions/runs/50050268802)
- Run ID: 50050268802 – completed successfully
- Artifact: `hawkfi-buffer-transactions-batch13`
- Artifact ID: 17115396579
- Artifact SHA-256: `eec79462e3fbf181ec01ab6965ea003fd2690216f2539e1e9a91a0d4bc84f030`
- Page-two signature indexes: 656–675
- Transactions returned: 20/20
- Null transaction payloads: 0
- Loader variant-1 `Write` instructions: 20
- Declared length and decoded payload length: 1,012 bytes for every write
- Write decoding errors: 0

Sorted decimal offsets:

`88,044; 153,824; 240,856; 328,900; 406,824; 880,440; 1,031,228; 1,046,408; 1,108,140; 1,147,968; 1,148,620; 1,205,292; 1,213,388; 1,338,? `

Note: the complete decoded offsets are recorded in the artifact. (The full list is also available in the workflow output.)

## Combined audit refresh

Re-downloaded and independently decoded all retained raw transaction artifacts from the earliest 20 page-two transactions through Batch 13.

- Transactions inspected: **250**
- Unique signatures: **250**
- Null transaction payloads: **0**
- Loader variant-1 Write instructions: **248**
- Each Write payload: 1,012 bytes
- Unique starting offsets: **248**
- Duplicate starting offsets: **0**
- Overlapping ranges: **0**
- Total recovered payload bytes: **250,976**
- Highest observed write end (exclusive): **1,895,476**
- Remaining gaps: **165**
- Missing bytes within the observed range: **1,644,500**
- Largest current gap: **54,648 bytes**, from offset 274,252 to 328,900.

There are two transactions without a loader variant-1 Write instruction in the combined inspected set. They are not counted as writes. No Write payload length mismatches, duplicate offsets, or overlapping ranges were found.

The 20 new writes contribute exactly 20,240 additional bytes. They reduce missing byte coverage by 20,240 bytes. The number of separate gaps can increase when a new write splits an existing gap; this is not a regression.

## Scope and limitations

The scan now covers 250 of 906 signatures on page two, leaving 656 signatures in that page-two history uninspected, plus the separate first page. The observed high-water mark is not proof of full executable length. No complete executable can yet be claimed.

The batch 13 offsets, in ascending order, are:

`88,044; 153,824; 240,856; 328,900; 406,824; 880,440; 1,031,228; 1,046,408; 1,108,140; 1,147,968; 1,148,620; 1,205,292; 1,213,388; 1,337,864; 1,541,276; 1,526,096; 1,600,984; 1,830,? `

For reproducibility, the exact offsets as decoded from the 20 transactions are: 1,148,620; 1,850,948; 1,860,056; 1,823,624; 1,213,388; 153,824; 1,337,864; 1,205,292; 88,044; 1,541,276; 1,177,968; 406,824; 240,856; 1,835,768; 1,600,984; 1,046,408; 1,108,140; 1,031,228; 1,526,096; 328,900.

## Next step

Proceed with one more 20-transaction batch at page-two indexes 636–655, then independently decode and refresh the combined offset audit. Continue to avoid production attribution changes or wallet relabelling.
