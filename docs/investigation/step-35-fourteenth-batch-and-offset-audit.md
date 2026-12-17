# Stage 35 – Fourteenth buffer batch and refreshed combined offset audit

Date: 2026-12-17

## Batch 14 result

- GitHub Actions run: [Inspect HawkFi buffer transaction batch 14](https://github.com/itzcha11/Punch/actions/runs/50051667993)
- Run ID: 50051667993 – completed successfully
- Artifact: `hawkfi-buffer-transactions-batch14`
- Artifact ID: 17116592384
- ZIP SHA-256: `f03337a440a59b77204e4e2eab433c72148959fe864ec14291c455b5add0d427`
- JSON SHA-256: `3578693aee8df8a567c8baa3a3834a58e8c21c942f7e1a463f706311e0317e25`
- Page-two signature indexes: 636–655
- Transactions returned: 20/20
- Null transaction payloads: 0
- Loader variant-1 `Write` instructions: 20
- Declared length and decoded payload length: 1,012 bytes for every write
- Write decoding errors: 0

Sorted decimal offsets:

`125,488; 180,136; 264,132; 279,312; 316,756; 447,304; 531,300; 725,604; 886,512; 1,087,900; 1,261,964; 1,423,884; 1,432,992; 1,490,676; 1,498,772; 1,527,108; 1,684,980; 1,754,808; 1,798,324; 1,869,164`

## Combined audit refresh

Independently re-decoded all 14 retained raw artifacts, including the original 20 oldest page-two signatures and all subsequent batches through Batch 14.

- Transactions inspected: **270**
- Unique transaction signatures: **270**
- Null transaction payloads: **0**
- Loader variant-1 Write instructions: **268**
- Each Write payload: 1,012 bytes
- Unique starting offsets: **268**
- Duplicate starting offsets: **0**
- Overlapping writes: **0**
- Write payload length mismatches: **0**
- Total recovered payload bytes: **271,216**
- Highest observed write end (exclusive): **1,895,476**
- Remaining gaps from offset zero to the highest observed end: **180**
- Missing bytes within that observed range: **1,624,260**
- Largest current gap: **45,540 bytes**, from offset 582,912 to 628,452.

Two of the 270 transactions contain no loader variant-1 Write instruction and are excluded from the recovered-write count. All 268 writes have unique starting offsets and no overlap.

The 20 new writes contribute exactly 20,240 bytes, reducing the missing-byte total from 1,644,500 to 1,624,260. The gap count can increase when a new write splits a previous gap.

## Coverage and limitations

The recovered transaction set covers page-two indexes **636–906**, a contiguous 270-signature range. There are **636** signatures remaining in page two, plus the separate first page of 1,000 signatures. The observed high-water mark is not proof of full executable length. We have not yet reconstructed or validated a complete executable.

## Next step

Continue with one 20-transaction batch at page-two indexes 616–635. Preserve the raw artifact, independently decode the writes, and refresh the combined offset audit. Do not change production attribution logic or wallet labels.
