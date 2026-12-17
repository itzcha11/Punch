# Stage 27 – Eighth buffer transaction payload batch

## Result

A paced batch of 20 finalized transaction payloads completed successfully. All 20 returned transaction payloads contained successful Upgradeable BPF Loader `Write` instructions.

The instructions were independently decoded from base58 instruction data:
- Loader program: `BPFLoaderUpgradeab1e11111111111111111111111`
- Variant: `1` (`Write`)
- Declared payload length: `1,012` bytes
- Actual payload length: `1,012` bytes
- All 20 decoded lengths matched.

Decoded offsets (sorted):
`1,571,636; 1,669,776; 1,669,800; 1,772,012; 1,773,024; 1,778,084; 1,779,096; 1,781,120; 1,875,212; 1,875,236; 1,876,248; 1,877,260; 1,878,272; 1,879,284; 1,880,296; 1,884,344; 1,886,368; 1,889,404; 1,890,416; 1,892,440`.

## Cumulative inspection

- 149 loader `Write` instructions directly inspected across eight bounded batches.
- One buffer setup transaction separately identified.
- All inspected writes contain 1,012 bytes and their offsets are non-sequential.
- These batches are samples from the complete 906-signature second page; they are not yet a complete inventory.

## Relevance to attribution

The historical executable is being recovered to inspect the exact HawkFi program logic active around the target transactions. This may clarify how its exact-source profit-share instruction selects and routes token amounts, helping us distinguish program-routed payments from independent holder buys/sells.

The byte recovery itself does not identify traders. Trader attribution still requires transaction-level wallet/account/authority and token-balance evidence.

## Evidence

- Workflow: https://github.com/itzcha11/Punch/actions/runs/50044819932
- Artifact ID: `17109803758`
- Artifact: `hawkfi-buffer-transactions-batch8`

## Next step

Continue a further bounded payload batch, then consolidate all inspected writes into an offset-based inventory. The goal is to determine whether complete executable recovery is feasible before investing in full assembly and ELF analysis.
