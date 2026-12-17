# Stage 37 – Sixteenth buffer batch and offset audit

Date: 2026-12-17

## Batch 16 result

- GitHub Actions run: [Inspect HawkFi buffer transaction batch 16](https://github.com/itzcha11/Punch/actions/runs/50054516836)
- Run ID: 50054516836 – completed successfully
- Artifact ID: 17117950202
- Artifact ZIP SHA-256: `06794a720222c1a761c1904e4e661e710f8966f94b6cc08da946f8987b22723d`
- Page-two signature indexes: 596–615
- Transactions returned: 20/20
- Null transaction payloads: 0
- Loader variant-1 `Write` instructions: 20
- Declared and decoded payload length: 1,012 bytes per write
- Decoding errors: 0

Sorted decimal offsets:

`119,416; 229,724; 324,852; 347,116; 449,328; 485,760; 490,820; 552,552; 554,576; 642,620; 704,352; 747,868; 785,312; 957,352; 961,400; 1,021,108; 1,335,840; 1,363,164; 1,626,284; 1,838,804`

## Combined audit refresh

Independently decoded all 16 retained raw artifacts, covering the original oldest page-two signatures and batches through Batch 16.

- Transactions inspected: **310**
- Unique signatures: **310**
- Null transaction payloads: **0**
- Loader variant-1 Write instructions: **308**
- Unique starting offsets: **308**
- Duplicate offsets: **0**
- Overlapping writes: **0**
- Declared/decoded payload length mismatches: **0**
- Total recovered payload bytes: **311,696**
- Highest observed write end (exclusive): **1,895,476**
- Gaps from offset zero to high-water mark: **217**
- Missing bytes within that observed range: **1,583,780**
- Largest current gap: **36,432 bytes**, from offset 280,324 to 316,756.

Two of the 310 transactions contain no variant-1 Write instruction. The 20 new writes add 20,240 bytes, reducing missing bytes from 1,604,020 to 1,583,780. The gap count may increase when a new write splits an existing gap.

## Coverage and limitations

The contiguous inspected range now covers page-two indexes **596–906**, or 310 signatures. There are **596** signatures left in page two (indexes 0–595), plus the separate first page of 1,000 signatures. This is 1,596 uninspected signatures in the currently identified 1,906-signature inventory.

The observed high-water mark is not proof of the executable's complete length. No complete executable has yet been reconstructed or validated. This is supporting evidence about HawkFi's program behaviour, not proof of buyer/seller identities across PUNCH.

## Next step

Inspect the next 20 signatures at page-two indexes 576–595, retain the raw artifact, independently decode the writes, and refresh this combined audit. Do not change production attribution logic or wallet labels.
