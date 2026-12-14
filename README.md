# Punch site, live data

The site is plain files: `index.html` and `holders.json`. A GitHub Action rebuilds `holders.json`
from live Solana data every 15 minutes, and GitHub Pages serves it. No server, no cost.

## Setup (about 10 minutes)

1. **Helius key.** Make a free account at helius.dev and copy your API key.
2. **GitHub repo.** Create a new repository and upload everything in this folder,
   including the hidden `.github` folder.
3. **Add the key.** Repo > Settings > Secrets and variables > Actions > New repository secret.
   Name `HELIUS_API_KEY`, value your key.
4. **Turn on Pages.** Repo > Settings > Pages > Deploy from branch > `main` / root.
5. **First run.** Repo > Actions > "Update Punch data" > Run workflow. Check the log. It should
   print supply, candles, new swaps and holders. After that it runs by itself every 15 minutes.
6. Your site is at `https://<your-username>.github.io/<repo-name>/`.

## Exclude the pool wallets

The liquidity pool / bonding curve holds a large balance and would show as the top holder.
In the first run log, note the wallet with the biggest balance, then add it to
Settings > Secrets and variables > Actions > Variables > `EXCLUDE_WALLETS` (comma separated).

## Notes

- Market cap = price x current supply, so candles before any burns are approximate.
- Tiers use each wallet's first swap-buy. Wallets that only received tokens by transfer are not tiered.
- The first run reads the whole history since launch. Later runs only read new trades.
- The included `holders.json` is example data and is replaced on the first successful run.
