
// Diagnostic only: inspect recent PUNCH token-account activity for 10 current
// holders who have no recorded swap-based first buy.
// Does NOT modify state.json or holders.json.

import fs from 'node:fs';

const MINT = 'DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump';
const KEY = process.env.HELIUS_API_KEY;

if (!KEY) throw new Error('HELIUS_API_KEY is not set');

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const STATE_FILE = 'state.json';
const SAMPLE_SIZE = 10;
const SIGNATURE_LIMIT_PER_ACCOUNT = 100;
const DELAY_MS = 150;
const MAX_RETRIES = 5;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function rpc(method, params, tries = MAX_RETRIES) {
  let lastError;

  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params
        })
      });

      if (!response.ok) {
        const body = (await response.text()).slice(0, 250);
        const error = new Error(
          `${method}: HTTP ${response.status}: ${body}`
        );

        // Retry rate limits and server errors only.
        if (response.status !== 429 && response.status < 500) {
          throw error;
        }

        lastError = error;
      } else {
        const json = await response.json();

        if (json.error) {
          const error = new Error(
            `${method}: ${JSON.stringify(json.error)}`
          );

          // Retry only temporary RPC errors.
          const code = json.error.code;
          if (code !== -32005 && code !== -32603) {
            throw error;
          }

          lastError = error;
        } else {
          return json.result;
        }
      }
    } catch (error) {
      // Do not retry permanent RPC or HTTP errors.
      if (
        error.message.includes('Transaction version') ||
        error.message.includes('HTTP 4')
      ) {
        throw error;
      }

      lastError = error;
    }

    if (attempt < tries - 1) {
      const wait = Math.min(1000 * (2 ** attempt), 12000);

      console.warn(
        `Retrying ${method} (${attempt + 1}/${tries}) in ${wait}ms: ${lastError.message}`
      );

      await sleep(wait);
    }
  }

  throw lastError || new Error(`${method} failed`);
}

function amountForOwner(balances, owner, mint) {
  let total = 0;

  for (const entry of balances || []) {
    if (entry.mint !== mint) continue;

    // Ignore entries explicitly belonging to another wallet.
    if (entry.owner && entry.owner !== owner) continue;

    const raw =
      entry.uiTokenAmount?.uiAmountString ??
      entry.uiTokenAmount?.uiAmount ??
      0;

    const value = Number(raw);

    if (Number.isFinite(value)) total += value;
  }

  return total;
}

// Load existing state without modifying it.
let state;

try {
  state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
} catch (error) {
  throw new Error(`Could not read ${STATE_FILE}: ${error.message}`);
}

const walletState = state.wallets || {};

// Fetch all current positive-balance owners.
const balances = new Map();

for (let page = 1; ; page++) {
  const result = await rpc('getTokenAccounts', {
    mint: MINT,
    page,
    limit: 1000
  });

  const accounts = result?.token_accounts || [];

  if (!accounts.length) break;

  for (const account of accounts) {
    const owner = account.owner;
    const amount =
      Number(account.amount) /
      (10 ** Number(account.decimals ?? 6));

    if (!owner || !Number.isFinite(amount) || amount <= 0) continue;

    balances.set(owner, (balances.get(owner) || 0) + amount);
  }

  console.log(
    `Read token-account page ${page}: ${balances.size} distinct owners so far`
  );

  await sleep(DELAY_MS);
}

// Find holders without a tracked first buy.
const untracked = [...balances.entries()]
  .filter(([wallet]) => !walletState[wallet]?.first)
  .sort((a, b) => a[0].localeCompare(b[0]));

if (!untracked.length) {
  throw new Error('No currently untracked positive-balance wallets found.');
}

// Deterministic sample of 10 wallets.
const sample = untracked.slice(0, SAMPLE_SIZE);

console.log(`Current positive-balance owners: ${balances.size}`);
console.log(`Untracked owners found: ${untracked.length}`);
console.log(`Testing ${sample.length} wallets.`);

const results = [];

for (let index = 0; index < sample.length; index++) {
  const [owner, currentBalance] = sample[index];

  console.log(`\n[${index + 1}/${sample.length}] ${owner}`);

  // Find current token accounts belonging to this wallet.
  const tokenAccountsResult = await rpc('getTokenAccountsByOwner', [
    owner,
    { mint: MINT },
    { encoding: 'jsonParsed' }
  ]);

  const tokenAccounts = (tokenAccountsResult?.value || [])
    .map(item => item.pubkey)
    .filter(Boolean);

  const signatures = new Map();

  // Retrieve recent signatures for each token account.
  for (const tokenAccount of tokenAccounts) {
    const page = await rpc('getSignaturesForAddress', [
      tokenAccount,
      { limit: SIGNATURE_LIMIT_PER_ACCOUNT }
    ]);

    for (const item of page || []) {
      if (item.signature) {
        signatures.set(item.signature, item);
      }
    }

    await sleep(DELAY_MS);
  }

  const orderedSignatures = [...signatures.values()]
    .sort((a, b) => (a.blockTime || 0) - (b.blockTime || 0));

  const inbound = [];
  const outbound = [];
  const errors = [];

  // Inspect token balance changes in each transaction.
  for (let i = 0; i < orderedSignatures.length; i++) {
    const signatureInfo = orderedSignatures[i];

    try {
      const tx = await rpc('getTransaction', [
        signatureInfo.signature,
        {
          encoding: 'jsonParsed',
          commitment: 'confirmed',
          maxSupportedTransactionVersion: 1
        }
      ]);

      if (tx?.meta) {
        const pre = amountForOwner(
          tx.meta.preTokenBalances,
          owner,
          MINT
        );

        const post = amountForOwner(
          tx.meta.postTokenBalances,
          owner,
          MINT
        );

        const delta = post - pre;

        if (delta > 0) {
          inbound.push({
            signature: signatureInfo.signature,
            timestamp: tx.blockTime || signatureInfo.blockTime || null,
            amount: delta
          });
        }

        if (delta < 0) {
          outbound.push({
            signature: signatureInfo.signature,
            timestamp: tx.blockTime || signatureInfo.blockTime || null,
            amount: -delta
          });
        }
      }
    } catch (error) {
      errors.push({
        signature: signatureInfo.signature,
        message: error.message
      });
    }

    if ((i + 1) % 20 === 0) {
      console.log(
        `  inspected ${i + 1}/${orderedSignatures.length} transactions`
      );
    }

    await sleep(DELAY_MS);
  }

  const firstObservedInbound = inbound.length
    ? inbound.reduce((earliest, item) =>
        item.timestamp < earliest.timestamp ? item : earliest
      )
    : null;

  const result = {
    wallet: owner,
    currentBalance,
    tokenAccounts,
    signaturesFound: orderedSignatures.length,
    transactionsWithErrors: errors.length,
    inboundTransfersOrAcquisitions: inbound.length,
    outboundTransfersOrDisposals: outbound.length,
    earliestObservedInbound: firstObservedInbound,
    latestObservedInbound: inbound.length
      ? inbound[inbound.length - 1]
      : null,
    errors,
    note: 'Diagnostic only. A positive token-balance delta can be a transfer, swap, mint, or other acquisition. This sample covers current token accounts and recent signatures, not complete historical holding time.'
  };

  results.push(result);

  console.log(JSON.stringify({
    wallet: result.wallet,
    currentBalance: result.currentBalance,
    tokenAccounts: result.tokenAccounts.length,
    signaturesFound: result.signaturesFound,
    inbound: result.inboundTransfersOrAcquisitions,
    outbound: result.outboundTransfersOrDisposals,
    earliestObservedInbound: result.earliestObservedInbound,
    transactionsWithErrors: result.transactionsWithErrors
  }, null, 2));
}

// Save diagnostic results separately.
const output = {
  generatedAt: new Date().toISOString(),
  mint: MINT,
  sampleSize: results.length,
  currentPositiveBalanceOwners: balances.size,
  untrackedOwnersFound: untracked.length,
  signatureLimitPerAccount: SIGNATURE_LIMIT_PER_ACCOUNT,
  results
};

fs.writeFileSync(
  'transfer-test-results.json',
  JSON.stringify(output, null, 2)
);

console.log('\nDiagnostic complete. Wrote transfer-test-results.json');
console.log('No changes were made to state.json or holders.json.');
