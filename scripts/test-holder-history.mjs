
// Diagnostic: inspect PUNCH holding history for 10 current untracked holders.
// Does NOT modify state.json or holders.json.

import fs from 'node:fs';

const MINT = 'DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump';
const KEY = process.env.HELIUS_API_KEY;

if (!KEY) throw new Error('HELIUS_API_KEY is not set');

const RPC = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const SAMPLE_SIZE = 10;
const SIGNATURE_LIMIT = 100;
const DELAY_MS = 150;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function rpc(method, params, retries = 5) {
  let lastError;

  for (let attempt = 0; attempt < retries; attempt++) {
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

      const body = await response.text();

      if (!response.ok) {
        const error = new Error(
          `${method}: HTTP ${response.status}: ${body.slice(0, 250)}`
        );

        if (response.status !== 429 && response.status < 500) {
          throw error;
        }

        lastError = error;
      } else {
        const json = JSON.parse(body);

        if (json.error) {
          const error = new Error(
            `${method}: ${JSON.stringify(json.error)}`
          );

          if (![-32005, -32603].includes(json.error.code)) {
            throw error;
          }

          lastError = error;
        } else {
          return json.result;
        }
      }
    } catch (error) {
      if (
        error.message.includes('Transaction version') ||
        error.message.includes('HTTP 4')
      ) {
        throw error;
      }

      lastError = error;
    }

    if (attempt < retries - 1) {
      const wait = Math.min(1000 * (2 ** attempt), 12000);
      console.warn(`Retrying ${method} in ${wait}ms: ${lastError.message}`);
      await sleep(wait);
    }
  }

  throw lastError || new Error(`${method} failed`);
}

function ownerBalance(entries, owner) {
  let total = 0;

  for (const entry of entries || []) {
    if (entry.mint !== MINT) continue;
    if (entry.owner && entry.owner !== owner) continue;

    const amount = Number(
      entry.uiTokenAmount?.uiAmountString ??
      entry.uiTokenAmount?.uiAmount ??
      0
    );

    if (Number.isFinite(amount)) total += amount;
  }

  return total;
}

// Read existing state without modifying it.
const state = JSON.parse(fs.readFileSync('state.json', 'utf8'));
const walletState = state.wallets || {};

// Get all current positive-balance owners.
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
      Number(account.amount) / (10 ** Number(account.decimals ?? 6));

    if (!owner || !Number.isFinite(amount) || amount <= 0) continue;

    balances.set(owner, (balances.get(owner) || 0) + amount);
  }

  console.log(`Balance scan page ${page}: ${balances.size} owners`);
  await sleep(DELAY_MS);
}

const untracked = [...balances.entries()]
  .filter(([wallet]) => !walletState[wallet]?.first)
  .sort((a, b) => a[0].localeCompare(b[0]));

const sample = untracked.slice(0, SAMPLE_SIZE);

if (!sample.length) {
  throw new Error('No untracked positive-balance wallets found.');
}

console.log(`Current holders: ${balances.size}`);
console.log(`Untracked holders: ${untracked.length}`);
console.log(`Inspecting ${sample.length} wallets`);

const results = [];

for (let index = 0; index < sample.length; index++) {
  const [owner, currentBalance] = sample[index];

  console.log(`\n[${index + 1}/${sample.length}] ${owner}`);

  const accountsResult = await rpc('getTokenAccountsByOwner', [
    owner,
    { mint: MINT },
    { encoding: 'jsonParsed' }
  ]);

  const tokenAccounts = (accountsResult?.value || [])
    .map(account => account.pubkey)
    .filter(Boolean);

  const signatures = new Map();

  for (const tokenAccount of tokenAccounts) {
    const page = await rpc('getSignaturesForAddress', [
      tokenAccount,
      { limit: SIGNATURE_LIMIT }
    ]);

    for (const item of page || []) {
      if (item.signature) signatures.set(item.signature, item);
    }

    await sleep(DELAY_MS);
  }

  const ordered = [...signatures.values()]
    .sort((a, b) => (a.blockTime || 0) - (b.blockTime || 0));

  const events = [];
  const errors = [];

  for (let i = 0; i < ordered.length; i++) {
    const signature = ordered[i];

    try {
      const tx = await rpc('getTransaction', [
        signature.signature,
        {
          encoding: 'jsonParsed',
          commitment: 'confirmed',
          maxSupportedTransactionVersion: 1
        }
      ]);

      if (!tx?.meta) continue;

      const before = ownerBalance(tx.meta.preTokenBalances, owner);
      const after = ownerBalance(tx.meta.postTokenBalances, owner);
      const delta = after - before;

      if (delta !== 0) {
        events.push({
          signature: signature.signature,
          timestamp: tx.blockTime || signature.blockTime || null,
          amount: Math.abs(delta),
          direction: delta > 0 ? 'inbound' : 'outbound'
        });
      }
    } catch (error) {
      errors.push({
        signature: signature.signature,
        message: error.message
      });
    }

    if ((i + 1) % 20 === 0) {
      console.log(`  Inspected ${i + 1}/${ordered.length} transactions`);
    }

    await sleep(DELAY_MS);
  }

  const inbound = events.filter(event => event.direction === 'inbound');
  const outbound = events.filter(event => event.direction === 'outbound');

  const result = {
    wallet: owner,
    currentBalance,
    tokenAccounts,
    signaturesInspected: ordered.length,
    inboundEvents: inbound.length,
    outboundEvents: outbound.length,
    earliestObservedInbound: inbound[0] || null,
    latestObservedInbound: inbound.at(-1) || null,
    events,
    errors,
    limitation: 'Only recent signatures for current token accounts are inspected. Historical closed token accounts may be missing. Inbound balance changes are not necessarily direct transfers.'
  };

  results.push(result);

  console.log(JSON.stringify({
    wallet: owner,
    currentBalance,
    signaturesInspected: ordered.length,
    inbound: inbound.length,
    outbound: outbound.length,
    earliestObservedInbound: result.earliestObservedInbound,
    errors: errors.length
  }, null, 2));
}

const output = {
  generatedAt: new Date().toISOString(),
  mint: MINT,
  currentPositiveBalanceOwners: balances.size,
  untrackedOwnersFound: untracked.length,
  sampleSize: results.length,
  signatureLimitPerAccount: SIGNATURE_LIMIT,
  results
};

fs.writeFileSync(
  'holder-history-results.json',
  JSON.stringify(output, null, 2)
);

console.log('\nDiagnostic complete.');
console.log('Created holder-history-results.json');
console.log('state.json and holders.json were not modified.');
