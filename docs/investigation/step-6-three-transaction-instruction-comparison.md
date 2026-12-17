# Stage 3 – Step 6: Compare the three HawkFi transaction instruction layouts

## Scope and source
Compared the three transaction records already present in `trade-attribution-parsed-batch-00775.json` on this branch. This is a local dataset comparison only: no RPC re-fetch, broad scan, or code/attribution-rule changes.

Transactions:
- `3CrEhDng...` (slot 480368036)
- `4v7GSVhC...` (slot 480371412)
- `5K85Pj...` (slot 480373661)

## What is consistent
All three records have the same two transaction signers:
- `HAWK3BVnwptKRFYfVoVGhBc2TYxpyG9jmAbkHeW9tyKE`
- `dche7M2764e8AxNihBdn7uffVzZvTBNeL8x4LZg5E2c`

All three include HawkFi program instructions and the HawkFi PDA `HjbQfd...`. All three also include the Meteora DLMM program ID `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo` in the transaction's account references. Therefore, merely seeing HawkFi, the PDA, or the Meteora program among the account references does not distinguish the two 8%-allocation examples from the counterexample.

## Top-level instruction layout

| Transaction | Top-level instruction layout in parsed record | PUNCH delta to `4K3a2uc...` |
|---|---|---:|
| `3CrEhDng...` | HawkFi instruction; HawkFi instruction with Jupiter accounts | +1,093.930987 |
| `4v7GSVhC...` | HawkFi instruction; PumpSwap program instruction; HawkFi instruction with Jupiter accounts; HawkFi instruction | +225.327628 |
| `5K85Pj...` | ATA create-idempotent; then four HawkFi instructions | 0 |

The two positive-allocation transactions have distinct top-level layouts from one another, so a simplistic rule based on the number or position of top-level instructions is not supported.

## Balance comparison

- `3CrEhDng...`: source `7EHKrj...` -13,674.137349 PUNCH; `4K3a2uc...` +1,093.930987; PumpSwap pool owner `FnMRwJ...` +12,580.206361; HawkFi PDA +0.000001.
- `4v7GSVhC...`: source `7EHKrj...` -2,816.595359 PUNCH; `4K3a2uc...` +225.327628; PumpSwap pool owner `FnMRwJ...` +2,591.267730; HawkFi PDA +0.000001.
- `5K85Pj...`: source `7EHKrj...` -8,324.134861 PUNCH; PumpSwap pool owner `FnMRwJ...` +8,324.134843; HawkFi PDA +0.000018; `4K3a2uc...` no PUNCH delta.

## Important dataset limitation
The parsed records contain top-level instruction program IDs, account lists and opaque instruction data, plus pre/post PUNCH balances. They do **not** contain a decoded inner-instruction/CPI trace or decoded HawkFi instruction names/arguments. The prior transaction-level descriptions of nested `Meteora ClaimFee2` and token transfers were based on separately inspected evidence, but this batch file alone cannot reconstruct those inner steps or compare their exact order.

The current comparison therefore establishes:
1. The three transactions share key program/account references.
2. The two allocation examples each credit `4K3a2uc...` with approximately 8% of the source PUNCH decrease.
3. The third transaction does not credit that wallet, despite the shared HawkFi/Meteora account references.
4. Top-level instruction layout alone does not explain the difference.

It does **not** yet establish which inner CPI discriminator, account argument, or state condition controls the allocation.

## Next small step
Locate the original raw transaction response or an existing artifact that preserves `meta.innerInstructions` for these three signatures. If it is not already stored in the repository, the next step should be a narrowly scoped retrieval of just these three signatures, then decode and compare their inner CPI instructions. Do not run another 12,832-transaction scan.
