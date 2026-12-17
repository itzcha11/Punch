# Stage 28 – Ninth buffer transaction payload batch

## Result

GitHub Actions run completed successfully and the raw artifact was downloaded and independently inspected.

- 20/20 transaction payloads returned; no null transactions.
- 19 transactions contained Upgradeable BPF Loader `Write` instructions.
- One transaction in the batch did not contain a loader `Write` instruction.
- All 19 writes decoded as loader variant 1 (`Write`).
- Every write declared 1,012 bytes and contained exactly 1,012 bytes.
- No decode-length mismatches were found.

## Decoded write offsets

Sorted offsets (decimal):

`129,536; 152,812; 530,288; 533,324; 578,864; 628,452; 639,584; 717,508; 812,636; 844,008; 937,112; 1,157,728; 1,260,952; 1,287,264; 1,295,360; 1,315,600; 1,353,044; 1,545,324; 1,883,332`.

## Cumulative inspection

- 168 loader `Write` instructions inspected across nine bounded batches (149 prior + 19 in this batch).
- One buffer setup transaction was separately identified.
- The ninth batch advances the second-page scan by 20 transaction signatures (page indexes 736–755, zero-based).
- This is still a partial sample of the 906-signature second page, not a complete inventory.

## Relevance to holder attribution

These bytes are historical HawkFi executable payloads. Recovering the executable may let us inspect how `JupiterDynamicCpiExactSourceProfitShare` routes and calculates token payments, which can help distinguish program-routed payments from independent buys/sells.

This does not by itself identify a buyer or seller. The actual trader attribution still depends on transaction-level token-account ownership, authorities, instruction flow, and wallet balance changes.

## Evidence

- Workflow run: https://github.com/itzcha11/Punch/actions/runs/50045863994
- Artifact ID: `17111177572`
- Artifact: `hawkfi-buffer-transactions-batch9`
- Artifact SHA-256 reported by GitHub: `faf3847b633d52d3043787bc08423fccda8f15aa0572e7aa0a403871a9d9fe15`

## Next step

Continue one more bounded 20-signature batch, then pause for an offset coverage/overlap audit across the collected batches. Do not assemble an executable or claim completeness until gaps, overlaps, and the remaining signature pages have been checked.
