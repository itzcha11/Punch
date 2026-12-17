# Stage 25 – Sixth buffer transaction payload batch

## Result

A paced batch of 20 finalized transaction payloads completed successfully.

All 20 transactions contained one successful Upgradeable BPF Loader `Write` instruction:
- Variant: `1`
- Declared length: `1,012` bytes
- Actual payload length: `1,012` bytes
- No missing transaction payloads and no other loader instruction variants in this batch.

Decoded offsets (sorted):
`664,884; 768,108; 867,284; 869,308; 870,320; 969,496; 975,568; 1,068,672; 1,072,720; 1,075,756; 1,079,804; 1,082,840; 1,171,896; 1,176,956; 1,277,144; 1,280,180; 1,285,240; 1,386,440; 1,485,616; 1,489,664`.

## Cumulative inspection

- 109 loader `Write` instructions directly inspected.
- One buffer setup transaction separately identified.
- Every inspected write has the same 1,012-byte payload length.
- The transaction order is not the byte order; reconstruction must use offsets.

## Evidence

- Workflow: https://github.com/itzcha11/Punch/actions/runs/50043788090
- Artifact ID: `17110787613`
- Artifact: `hawkfi-buffer-transactions-batch6`

## Limits and next step

No binary has been assembled. Full write coverage, gaps, overlaps, final length, and hash remain unverified. Continue with the next bounded batch.
