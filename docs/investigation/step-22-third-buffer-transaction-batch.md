# Stage 22 – Third buffer transaction payload batch

## Result

A paced batch retrieved 20 more finalized transactions successfully from the buffer's page-2 history.

All 20 transactions contain one successful Upgradeable BPF Loader `Write` instruction:
- Variant: `1` (`Write`)
- Declared data length: `1,012` bytes
- Actual payload bytes: `1,012` bytes per instruction
- No missing transaction payloads in this batch.

Decoded write offsets (sorted):
`28,336; 30,360; 56,672; 60,720; 66,792; 70,840; 71,852; 73,876; 74,888; 75,900; 76,912; 77,924; 162,932; 164,956; 175,076; 268,180; 272,228; 273,240; 374,440; 377,476`.

This further confirms the write format and that offsets are widely non-sequential. A full inventory is required to determine byte coverage and overlaps.

## Evidence

- Workflow: https://github.com/itzcha11/Punch/actions/runs/50042810131
- Artifact ID: `17109397529`
- Artifact: `hawkfi-buffer-transactions-batch3`

## Cumulative inspection

- 20 earliest transactions from Stage 20: 19 loader writes plus one buffer setup transaction.
- 10 additional writes from Stage 21.
- 20 additional writes in this stage.
- Total directly inspected so far: 49 loader Write instructions, plus one setup transaction.

## Limits

No binary has been assembled and no completeness/hash validation has been performed.

## Next step

Continue the same paced, read-only retrieval in the next bounded batch. Retain raw transaction data and classify each loader instruction by variant, offset, declared length, and payload length.
