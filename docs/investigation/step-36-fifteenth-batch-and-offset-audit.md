# Stage 36 – Fifteenth buffer batch and refreshed combined offset audit

Date: 2026-12-17

## Batch 15 result

- GitHub Actions run: [Inspect HawkFi buffer transaction batch 15](https://github.com/itzcha11/Punch/actions/runs/50053164770)
- Run ID: 50053164770 – completed successfully
- Artifact: `hawkfi-buffer-transactions-batch15`
- Artifact ID: 17114429621
- ZIP SHA-256: `9f6f7ea8a6f9fbf12766d545dde9623fce3c19fb28073d62b2547e9ca236b410`
- JSON SHA-256: `a21084c8eff68f2cdc5830274d17208ae2c29b2a7bce9dbffc52213e07e67128`
- Page-two signature indexes: 616–635
- Transactions returned: 20/20
- Null transaction payloads: 0
- Loader variant-1 `Write` instructions: 20
- Declared length and decoded payload length: 1,012 bytes for every write
- Write decoding errors: 0

Sorted decimal offsets:

`121,440; 148,764; 219,604; 436,172; 458,436; 459,448; 615,296; 695,244; 709,412; 853,116; 917,884; 1,153,680; 1,233,628; 1,457,280; 1,462,340; 1,516,988; 1,698,136; 1,712,304; 1,751,772; 1,777,072`

## Combined audit refresh

Independently re-decoded all 15 retained raw artifacts, including the original 20 oldest page-two signatures and all subsequent batches through Batch 15.

- Transactions inspected: **290**
- Unique transaction signatures: **290**
- Null transaction payloads: **0**
- Loader variant-1 Write instructions: **288**
- Each Write payload: 1,012 bytes
- Unique starting offsets: **288**
- Duplicate starting offsets: **0**
- Overlapping writes: **0**
- Write payload length mismatches: **0**
- Total recovered payload bytes: **291,456**
- Highest observed write end (exclusive): **1,895,476**
- Remaining gaps from offset zero to the highest observed end: **198**
- Missing bytes within that observed range: **1,604,020**
- Largest current gap: **45,540 bytes**, from offset 582,912 to 628,452.

Two of the 290 transactions contain no loader variant-1 Write instruction and are excluded from the recovered-write count. All 288 writes have unique starting offsets and no overlap.

The 20 new writes contribute exactly 20,240 bytes, reducing the missing-byte total from 1,624,260 to 1,604,020. The gap count can increase when a new write splits a previous gap.

## Coverage and limitations

The recovered transaction set covers page-two indexes **616–906**, a contiguous 290-signature range. There are **616** signatures remaining in page two (indexes 0–615), plus the separate first page of 1,000 signatures. On the current 1,906-signature inventory, 1,616 transactions remain uninspected. This does not prove that every signature contains a program Write instruction.

The observed high-water mark is not proof of full executable length. We have not yet reconstructed or validated a complete executable. This recovery work is an indirect investigation of HawkFi program behaviour; it does not independently identify genuine PUNCH buyers or sellers.

## Next step

Continue with one 20-transaction batch at page-two indexes 596–615. Preserve the raw artifact, independently decode the writes, and refresh the combined offset audit. Do not change production attribution logic or wallet labels.
