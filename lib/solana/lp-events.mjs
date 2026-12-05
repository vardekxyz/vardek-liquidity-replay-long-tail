// LP liquidity events from normalized transactions (see normalize.mjs), for Meteora DAMM v2.
//
// Evidence model. A removal is CONFIRMED only when all of these hold in a successful finalized transaction:
//  1. an Anchor event self-CPI of the pool's program (data = EVENT_IX_TAG ++ event discriminator ++ Borsh body)
//     decodes to the removal event (DAMM v2 EvtLiquidityChange change_type=1) for the pool.
//     Anchor's event-CPI handler only accepts that self-CPI when it is signed by the program's event-authority PDA,
//     which only the program itself can sign, so a successful tx cannot carry a forged event;
//  2. the instruction that emitted it is the program's remove instruction (remove_liquidity / remove_all_liquidity) for the same pool account;
//  3. the SPL token transfers out of that instruction's two pool vaults equal the amounts the event reports
//     (DAMM v2: transfer_fee_included_token_{a,b}_amount).
// Discriminators and layouts come from lib/solana/program-tables.json (pinned official IDL, scripts/pin-idls.mjs).
import tables from './program-tables.json' with { type: 'json' };
import { encodeBase58 } from './base58.mjs';

export const EVENT_IX_TAG = 'e445a52e51cb9a1d'; // sha256("anchor:event")[..8], little-endian as Anchor writes it
export const TOKEN_PROGRAMS = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);

export const PROGRAMS = {
  dammV2: {
    ...tables.programs.dammV2,
    label: 'Meteora DAMM v2',
    removeInstructions: ['remove_liquidity', 'remove_all_liquidity'],
    addInstructions: ['add_liquidity'],
    // account roles -> IDL account names; positions are looked up per instruction from the pinned IDL
    roles: { pool: 'pool', vaultA: 'token_a_vault', vaultB: 'token_b_vault', mintA: 'token_a_mint', mintB: 'token_b_mint' },
  },
};

const byDisc = Object.fromEntries(
  Object.entries(PROGRAMS).map(([k, p]) => [k, new Map(Object.entries(p.instructions).map(([name, v]) => [v.discriminator, name]))]),
);

/** Account of `role` in a decoded program instruction, by the instruction's IDL account order. */
export function accountOf(programKey, ix, role) {
  const p = PROGRAMS[programKey];
  const i = p.instructions[ix.name]?.accounts.indexOf(p.roles[role]);
  return i == null || i < 0 ? null : ix.accounts[i] ?? null;
}

export function programKeyFor(address) {
  return Object.keys(PROGRAMS).find((k) => PROGRAMS[k].address === address) ?? null;
}

// --- Borsh reader (little-endian, BigInt for 64/128-bit) ---
export class Reader {
  constructor(bytes, offset = 0) { this.b = Buffer.from(bytes); this.o = offset; }
  need(n) { if (this.o + n > this.b.length) throw Error('event body too short'); }
  u8() { this.need(1); return this.b[this.o++]; }
  u16() { this.need(2); const v = this.b.readUInt16LE(this.o); this.o += 2; return v; }
  u32() { this.need(4); const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  u64() { this.need(8); const v = this.b.readBigUInt64LE(this.o); this.o += 8; return v; }
  i64() { this.need(8); const v = this.b.readBigInt64LE(this.o); this.o += 8; return v; }
  u128() { const lo = this.u64(); const hi = this.u64(); return (hi << 64n) | lo; }
  bool() { return this.u8() !== 0; }
  pubkey() { this.need(32); const v = encodeBase58(this.b.subarray(this.o, this.o + 32)); this.o += 32; return v; }
  get rest() { return this.b.length - this.o; }
}

export function decodeFields(fields, reader) {
  const out = {};
  for (const [name, type] of fields) {
    if (!(type in reader) || typeof reader[type] !== 'function') throw Error(`unsupported field type ${type}`);
    out[name] = reader[type]();
  }
  return out;
}

const hex8 = (data, at = 0) => Buffer.from(data.subarray(at, at + 8)).toString('hex');

/** SPL Token / Token-2022 Transfer (3) and TransferChecked (12) -> {source, destination, amount} */
export function decodeTokenTransfer(ix) {
  if (!TOKEN_PROGRAMS.has(ix.programId) || ix.data.length < 9) return null;
  const tag = ix.data[0];
  if (tag === 3 && ix.accounts.length >= 3) return { source: ix.accounts[0], destination: ix.accounts[1], amount: Buffer.from(ix.data).readBigUInt64LE(1) };
  if (tag === 12 && ix.accounts.length >= 4 && ix.data.length >= 10) {
    return { source: ix.accounts[0], mint: ix.accounts[1], destination: ix.accounts[2], amount: Buffer.from(ix.data).readBigUInt64LE(1), decimals: ix.data[9] };
  }
  return null;
}

/**
 * Classify every instruction of `programKey` in a normalized tx.
 * -> { instructions: [{path, name|null, discriminator}], events: [{path, name|null, discriminator, decoded?}], unknown: [...] }
 */
export function classify(tx, programKey) {
  const p = PROGRAMS[programKey];
  const instructions = [];
  const events = [];
  for (const ix of tx.instructions) {
    if (ix.programId !== p.address) continue;
    if (ix.data.length >= 16 && hex8(ix.data) === EVENT_IX_TAG) {
      const disc = hex8(ix.data, 8);
      const name = Object.entries(p.events).find(([, e]) => e.discriminator === disc)?.[0] ?? null;
      const ev = { path: ix.path, stackHeight: ix.stackHeight, name, discriminator: disc };
      if (name) {
        const r = new Reader(ix.data, 16);
        ev.decoded = decodeFields(p.events[name].fields, r);
        ev.trailingBytes = r.rest; // Anchor events are append-only; extra bytes mean a newer layout, never a different prefix
      }
      events.push(ev);
      continue;
    }
    const disc = ix.data.length >= 8 ? hex8(ix.data) : null;
    instructions.push({ path: ix.path, stackHeight: ix.stackHeight, name: disc ? byDisc[programKey].get(disc) ?? null : null, discriminator: disc, accounts: ix.accounts });
  }
  return { instructions, events, unknown: instructions.filter((i) => !i.name) };
}

function outerIndex(path) { return path.split('.')[0]; }
function pathPos(path) { const [o, i] = path.split('.'); return [Number(o), i === undefined ? -1 : Number(i)]; }
function before(a, b) { const [ao, ai] = pathPos(a); const [bo, bi] = pathPos(b); return ao < bo || (ao === bo && ai < bi); }

/**
 * Liquidity changes of `pool` in a normalized transaction.
 * -> [{ kind: 'remove'|'add', confirmed, checks: {...}, instruction, eventPath, amounts, raw }]
 */
export function liquidityChanges(tx, programKey, pool) {
  const p = PROGRAMS[programKey];
  if (!tx.success) return [];
  const { instructions, events } = classify(tx, programKey);
  const out = [];
  for (const ev of events) {
    let kind = null;
    let amounts = null;
    if (programKey === 'dammV2' && ev.name === 'EvtLiquidityChange') {
      const d = ev.decoded;
      if (d.pool !== pool) continue;
      kind = d.change_type === 1 ? 'remove' : d.change_type === 0 ? 'add' : null;
      amounts = {
        tokenA: d.transfer_fee_included_token_a_amount, // leaves (or enters) the vault
        tokenB: d.transfer_fee_included_token_b_amount,
        tokenAReceived: d.token_a_amount, // after any Token-2022 transfer fee
        tokenBReceived: d.token_b_amount,
        reserveAAfter: d.reserve_a_amount,
        reserveBAfter: d.reserve_b_amount,
        liquidityDelta: d.liquidity_delta,
        owner: d.owner,
        position: d.position,
      };
    } else continue;
    if (!kind) continue;

    // the program instruction that emitted this event: the last one before it in the same outer group, one level up
    const parent = instructions
      .filter((i) => outerIndex(i.path) === outerIndex(ev.path) && before(i.path, ev.path) && (ev.stackHeight == null || i.stackHeight == null || i.stackHeight === ev.stackHeight - 1))
      .at(-1);
    const names = kind === 'remove' ? p.removeInstructions : p.addInstructions;
    const checks = { eventDecoded: true, successfulTx: true, parentInstruction: !!parent && names.includes(parent.name), poolAccount: false, vaultTransfers: false };
    let vaults = null;
    if (checks.parentInstruction) {
      checks.poolAccount = accountOf(programKey, parent, 'pool') === pool;
      vaults = { a: accountOf(programKey, parent, 'vaultA'), b: accountOf(programKey, parent, 'vaultB'), mintA: accountOf(programKey, parent, 'mintA'), mintB: accountOf(programKey, parent, 'mintB') };
      if (kind === 'remove') {
        // token transfers between the remove instruction and its event, out of the two vaults
        const transfers = tx.instructions
          .filter((i) => outerIndex(i.path) === outerIndex(ev.path) && before(parent.path, i.path) && before(i.path, ev.path))
          .map(decodeTokenTransfer)
          .filter(Boolean);
        const outA = transfers.filter((t) => t.source === vaults.a).reduce((s, t) => s + t.amount, 0n);
        const outB = transfers.filter((t) => t.source === vaults.b).reduce((s, t) => s + t.amount, 0n);
        checks.vaultTransfers = outA === amounts.tokenA && outB === amounts.tokenB;
        checks.transferredA = outA;
        checks.transferredB = outB;
      } else checks.vaultTransfers = null; // adds are context only
    }
    const confirmed = kind === 'remove' && checks.parentInstruction && checks.poolAccount && checks.vaultTransfers === true;
    out.push({ kind, confirmed, checks, instruction: parent ? { path: parent.path, name: parent.name } : null, eventPath: ev.path, eventTrailingBytes: ev.trailingBytes, vaults, amounts });
  }
  return out;
}
