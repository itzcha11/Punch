# Stage 29 – Tenth HawkFi buffer transaction batch

Date: 2026-12-17

## Scope

Inspected the next bounded set of 20 finalized transactions for upgrade buffer `GgyRggLL6F9LsezZpDga5J2rbtVkaZSfgBozCBS5dBkd`.

- GitHub Actions run: [#50046686227](https://github.com/itzcha11/Punch/actions/runs/50046686227)
- Workflow conclusion: success
- Artifact: `hawkfi-buffer-transactions-batch10` (artifact ID `17111113231`)
- Artifact SHA-256: `d00092fcec32a33b31b8d19ede1f8dac944187c3aa1be23e278ada8a23c6fdde`
- Page-two signature indexes: 716–735 (zero-based; end-exclusive 736)
- Transactions returned: 20/20
- Null transaction responses: 0

## Independent instruction decoding

The raw artifact was downloaded and independently decoded. For each transaction, top-level and inner instructions were checked for Upgradeable BPF Loader `Write` instructions.

- Loader `Write` instructions found: **20**
- All 20 decoded as variant 1 (`Write`)
- Every instruction declared a payload length of 1,012 bytes
- Every decoded payload contained exactly 1,012 bytes

Sorted write offsets (decimal):

```
79,948
196,328
257,048
452,364
526,240
677,028
838,948
881,452
1,052,480
1,061,588
1,089,924
1,158,740
1,174,932
1,207,316
1,239,700
1,397,572
1,427,932
1,508,892
1,579,732
1,634,380
```

Transaction slots covered: 475410583–475410592.

## Cumulative evidence

Across batches 2–10, the independently decoded count is now **188 loader Write instructions**, plus the separately identified buffer setup transaction. This count is an instruction count, not a claim that 188 unique or contiguous byte ranges have been reconstructed.

## Interpretation and limits

This batch adds another 20 confirmed 1,012-byte writes to the historical buffer evidence. It does not yet establish complete executable recovery. The next task is to consolidate the raw batches, sort all write ranges, and explicitly identify duplicate offsets, overlaps, gaps, and the maximum observed extent before attempting binary reconstruction.

This is an investigation-only evidence commit. No production attribution logic, wallet labels, or production data were changed.
