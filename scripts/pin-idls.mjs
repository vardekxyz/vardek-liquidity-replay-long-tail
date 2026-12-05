#!/usr/bin/env node
// Pin the instruction and event discriminators this app relies on, from the programs' official IDLs at a fixed
// commit, into lib/solana/program-tables.json (derived facts only: names, discriminators, the few layouts we decode,
// the source URL, commit and sha256 of the IDL file). Re-run to re-pin; the diff is the review surface.
//   node scripts/pin-idls.mjs <damm-v2-sdk commit>
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const [dammCommit] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(dammCommit ?? '')) {
  console.error('usage: node scripts/pin-idls.mjs <damm-v2-sdk commit sha>');
  process.exit(2);
}
const SOURCES = {
  dammV2: {
    repo: 'https://github.com/MeteoraAg/damm-v2-sdk',
    commit: dammCommit,
    path: 'src/idl/cp_amm.json',
    events: { EvtLiquidityChange: null },
  },
};

const hex = (bytes) => Buffer.from(bytes).toString('hex');
const out = { generated_by: 'scripts/pin-idls.mjs', programs: {} };
for (const [key, src] of Object.entries(SOURCES)) {
  const url = `${src.repo.replace('github.com', 'raw.githubusercontent.com')}/${src.commit}/${src.path}`;
  const res = await fetch(url, { redirect: 'error' });
  if (!res.ok) throw Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  const idl = JSON.parse(text);
  const types = new Map((idl.types ?? []).map((t) => [t.name, t]));
  const events = {};
  for (const e of idl.events ?? []) {
    if (!(e.name in src.events)) continue;
    const t = types.get(e.name);
    if (!t || t.type?.kind !== 'struct') throw Error(`${key}: no struct type for event ${e.name}`);
    events[e.name] = {
      discriminator: hex(e.discriminator),
      fields: t.type.fields.map((f) => [f.name, typeof f.type === 'string' ? f.type : JSON.stringify(f.type)]),
    };
  }
  for (const name of Object.keys(src.events)) if (!events[name]) throw Error(`${key}: event ${name} missing from IDL`);
  out.programs[key] = {
    address: idl.address,
    idl_version: idl.metadata?.version ?? null,
    source: { repo: src.repo, commit: src.commit, path: src.path, sha256: createHash('sha256').update(text).digest('hex') },
    instructions: Object.fromEntries(
      idl.instructions.map((i) => [i.name, { discriminator: hex(i.discriminator), accounts: i.accounts.map((a) => a.name), args: i.args.map((a) => [a.name, typeof a.type === 'string' ? a.type : JSON.stringify(a.type)]) }]),
    ),
    events,
  };
}
writeFileSync(new URL('../lib/solana/program-tables.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
for (const [k, p] of Object.entries(out.programs)) {
  console.log(`${k}: ${p.address} v${p.idl_version} ${Object.keys(p.instructions).length} instructions, sha256 ${p.source.sha256.slice(0, 16)}`);
}
