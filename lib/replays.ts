// Replay definitions: committed, public on-chain evidence only (no CoinGecko data is stored).
// Each fixtures/replays/<id>.json is produced by evidence/build-replay.mjs from a scan (evidence/scan-window.mjs).
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export type TokenMeta = { mint: string; symbol: string; decimals: number };
export type Removal = {
  signature: string;
  slot: number;
  blockTime: number;
  instruction: string;
  owner: string;
  position?: string | null;
  // u64 base units as decimal strings (exact)
  tokenAOut: string;
  tokenBOut: string;
  tokenAReceived?: string;
  tokenBReceived?: string;
  reserveAAfter?: string | null;
  reserveBAfter?: string | null;
  checks: { eventDecoded: boolean; parentInstruction: boolean; poolAccount: boolean; vaultTransfers: boolean };
};
export type Verdict = 'removal-found' | 'covered-no-removal' | 'incomplete';
export type Replay = {
  id: string;
  title: string;
  summary: string;
  pool: string;
  programKey: 'dammV2';
  program: string;
  dexLabel: string;
  pair: { a: TokenMeta; b: TokenMeta };
  // CoinGecko "token" parameter for the price series and which pair side it prices
  priceToken: 'base' | 'quote';
  priceSymbol: string;
  interval: { timeframe: 'minute' | 'hour'; aggregate: number };
  window: { t0: number; t1: number };
  context: { from: number; to: number };
  scan: {
    verdict: Verdict;
    provider: string;
    generatedAt: string;
    covered: boolean;
    reasons: string[];
    signaturesInWindow: number;
    failedInWindow: number;
    fetched: number;
    invokingProgram: number;
    instructionCounts: Record<string, number>;
    signaturePages: number;
    lowerBoundary: { kind?: 'older-signature' | 'pool-creation'; signature: string; slot: number; blockTime: number } | null;
    crossCheck: { provider: string; ok: boolean; count: number; onlyFirst: number; onlySecond: number } | null;
    idl: { repo: string; commit: string; sha256: string };
  };
  removals: Removal[];
  compare: { id: string; label: string } | null;
};

const DIR = path.join(process.cwd(), 'fixtures', 'replays');

export function replayIds(): string[] {
  return readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
}

export function loadReplay(id: string): Replay | null {
  if (!/^[a-z0-9-]{1,80}$/.test(id) || !replayIds().includes(id)) return null;
  return JSON.parse(readFileSync(path.join(DIR, `${id}.json`), 'utf8')) as Replay;
}

export function explorerLinks(signature: string) {
  return [
    { label: 'Solana Explorer', href: `https://explorer.solana.com/tx/${signature}` },
    { label: 'Solscan', href: `https://solscan.io/tx/${signature}` },
  ];
}
