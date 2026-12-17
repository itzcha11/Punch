# Stage 24 – Fifth buffer transaction payload batch

## Result

A paced batch of 20 more finalized transaction payloads completed successfully.

All 20 contained one successful Upgradeable BPF Loader `Write` instruction:
- Variant: `1`
- Declared and actual payload length: `1,012` bytes
- No missing transaction payloads and no non-Write loader instructions in this batch.

Decoded offsets (sorted):
`365,332; 463,496; 464,508; 465,520; 466,532; 667,920; 672,980; 673,992; 679,052; 769,120; 779,240; 877,404; 883,476; 979,616; 980,628; 983,664; 984,676; 1,083,852; 1,084,864; 1,186,064`.

## Cumulative inspection

- 89 loader `Write` instructions directly inspected.
- One buffer setup transaction separately identified.
- All inspected writes use the same 1,012-byte chunk format.
- Offsets vary widely and are not chronological, so full reconstruction requires offset-based sorting and a global gap/overlap audit.

## Evidence

- Workflow: https://github.com/itzcha11/Punch/actions/runs/50043404744
- Artifact ID: `17110303243`
- Artifact: `hawkfi-buffer-transactions-batch5`

## Limits and next step

No executable has been assembled and no hash comparison has been performed. Continue with the next bounded batch, preserving the raw transaction payloads.
