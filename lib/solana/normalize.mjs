// Normalize Solana getTransaction JSON (encoding "json"; legacy, v0 with loaded addresses, v1).
// Adapted from Vardek Market Intelligence research/transaction.mjs.
// Verified upstream reference: 86b73c9a35b77ffaf7c23b71c30f05653330f761.
// This app tracks per-account SPL token balance changes as BigInt base units with mint decimals.
import { decodeBase58 } from './base58.mjs';

function u64(value) {
  if (typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value)) {
    const n = BigInt(value);
    if (n <= 0xffffffffffffffffn) return n;
  }
  if (!Number.isSafeInteger(value) || value < 0) throw Error('unsafe amount');
  return BigInt(value);
}

export function normalizeTransaction(signature, tx) {
  if (typeof signature !== 'string' || !signature || !tx || !Number.isSafeInteger(tx.slot) || tx.slot < 0) throw Error('invalid transaction');
  const message = tx.transaction?.message;
  const meta = tx.meta;
  if (!message || !meta || !Array.isArray(message.accountKeys) || !Array.isArray(message.instructions)) throw Error('missing message or meta');
  if (tx.version !== undefined && tx.version !== 'legacy' && tx.version !== 0 && tx.version !== 1) throw Error('unsupported version');
  if (tx.version === 0 && message.addressTableLookups?.length && !meta.loadedAddresses) throw Error('missing loaded addresses');
  if (tx.transaction.signatures?.[0] !== signature) throw Error('first signature mismatch');
  const keys = [...message.accountKeys, ...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? [])];
  if (keys.some((k) => typeof k !== 'string' || !k)) throw Error('invalid account keys');
  const key = (i) => {
    if (!Number.isInteger(i) || i < 0 || i >= keys.length) throw Error('invalid account index');
    return keys[i];
  };
  const decode = (ix, path, stackHeight) => {
    if (!Array.isArray(ix.accounts) || typeof ix.data !== 'string') throw Error('invalid compiled instruction');
    return { path, programId: key(ix.programIdIndex), accounts: ix.accounts.map(key), data: decodeBase58(ix.data), stackHeight };
  };
  const inner = new Map();
  for (const group of meta.innerInstructions ?? []) {
    if (!Number.isInteger(group.index) || group.index < 0 || group.index >= message.instructions.length || inner.has(group.index) || !Array.isArray(group.instructions)) {
      throw Error('invalid inner instructions');
    }
    inner.set(group.index, group.instructions);
  }
  const instructions = message.instructions.flatMap((ix, i) => [
    decode(ix, String(i), 1),
    ...(inner.get(i) ?? []).map((x, j) => decode(x, `${i}.${j}`, x.stackHeight ?? null)),
  ]);

  const tokens = new Map();
  const side = (list, which) => {
    for (const b of list ?? []) {
      const address = key(b.accountIndex);
      const amount = u64(b.uiTokenAmount?.amount);
      const decimals = b.uiTokenAmount?.decimals;
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255 || typeof b.mint !== 'string') throw Error('invalid token balance');
      const t = tokens.get(address) ?? { address, mint: b.mint, owner: b.owner ?? null, decimals, pre: 0n, post: 0n };
      if (t.mint !== b.mint || t.decimals !== decimals) throw Error('token balance mint mismatch');
      t[which] = amount;
      tokens.set(address, t);
    }
  };
  side(meta.preTokenBalances, 'pre');
  side(meta.postTokenBalances, 'post');

  return {
    signature,
    slot: tx.slot,
    blockTime: tx.blockTime ?? null,
    success: meta.err === null,
    fee: u64(meta.fee),
    innerRecorded: Array.isArray(meta.innerInstructions),
    accountKeys: keys,
    instructions,
    tokenBalances: [...tokens.values()].map((t) => ({ ...t, delta: t.post - t.pre })),
  };
}
