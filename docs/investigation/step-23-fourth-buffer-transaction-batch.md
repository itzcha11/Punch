# Stage 23 – Fourth buffer transaction payload batch

## Result

A paced batch of 20 additional finalized transaction payloads completed successfully.

All 20 transactions contained one successful Upgradeable BPF Loader `Write` instruction:
- Variant: `1` (`Write`)
- Declared length: `1,012` bytes
- Actual payload length: `1,012` bytes
- No missing transaction payloads and no non-Write loader instructions in this batch.

Decoded offsets (sorted):
`266,156; 366,344; 367,356; 369,380; 372,416; 375,452; 469,568; 475,640; 476,652; 477,664; 478,676; 479,688; 480,700; 576,840; 579,876; 580,888; 581,900; 680,064; 681,076; 782,276`.

## Cumulative inspection

Directly inspected so far:
- 69 loader `Write` instructions across the four payload samples.
- One separate buffer setup transaction.
- Every inspected Write has a 1,012-byte data payload, and offsets are non-sequential.

This is evidence of a recoverable write stream, but not yet proof that every byte is present or that the historical ELF can be fully reconstructed.

## Evidence

- Workflow: https://github.com/itzcha11/Punch/actions/runs/50043145298
- Artifact ID: `17109604400`
- Artifact: `hawkfi-buffer-transactions-batch4`

## Next step

Continue in bounded, paced batches. Once the complete transaction set is classified, sort the writes by offset and test for gaps, overlaps, and consistency with the observed 1,924,096-byte extent.
