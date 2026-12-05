'use client';

import { replaySharePath } from '@/lib/replay-link.mjs';
import { useCallback, useState } from 'react';

export function CopyAction({ label, value, replay = false, replayTime, replayTarget, shortLabel }: { label: string; value?: string; replay?: boolean; replayTime?: number; replayTarget?: string; shortLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState<string | null>(null);
  const selectInput = useCallback((input: HTMLInputElement | null) => { if (input) { input.focus(); input.select(); } }, []);
  async function copy() {
    const text = replay
      ? new URL(replaySharePath(window.location.pathname, replayTime, replayTarget), window.location.origin).href
      : value ?? '';
    try {
      await navigator.clipboard.writeText(text);
      setFallback(null);
      setCopied(true);
    } catch {
      setCopied(false);
      setFallback(text);
    }
  }
  return (
    <span className="copy-action">
      <button type="button" className="btn secondary small" onClick={copy} aria-label={label}>{copied ? 'Copied' : shortLabel ?? label}</button>
      {copied && <span className="sr-only" role="status">{replayTime != null ? 'Replay moment copied' : replay ? 'Replay link copied' : 'Pool address copied'}</span>}
      {fallback && <input aria-label={replay ? 'Replay URL' : 'Pool address'} value={fallback} readOnly ref={selectInput} />}
    </span>
  );
}
