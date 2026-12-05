'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { CopyAction } from './copy-action';
import { usd } from '@/lib/format.mjs';
import { replayLocation, replaySharePath } from '@/lib/replay-link.mjs';

type Panel = 'chart' | 'events' | 'coverage';
type Speed = 1 | 4 | 16;
type Session = {
  time: number; t0: number; t1: number;
  seek: (time: number) => void; open: (id: string, time: number, panel: Panel) => void;
};
const Context = createContext<Session | null>(null);
export const useReplaySession = () => useContext(Context);
const clock = (time: number) => new Date(Math.floor(time) * 1000).toISOString().slice(11, 19);
const bound = (n: number, start: number, end: number) => Math.min(end, Math.max(start, n));

export function ReplaySession({ t0, t1, eventTimes, children }: { t0: number; t1: number; eventTimes: number[]; children: ReactNode }) {
  const [time, setTime] = useState(t1);
  const [speed, setSpeed] = useState<Speed>(4);
  const [running, setRunning] = useState(false);
  const [panel, setPanel] = useState<Panel>('chart');
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const [shareTarget, setShareTarget] = useState<string>();

  const ended = time >= t1;
  useEffect(() => {
    if (!running || ended) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsed = (now - last) / 1000;
      last = now;
      setTime(value => Math.min(t1, value + elapsed * speed));
    }, 250);
    return () => window.clearInterval(timer);
  }, [running, speed, t1, ended]);

  useEffect(() => {
    if (!target) return;
    const element = document.getElementById(target.id);
    if (!element) return;
    element.scrollIntoView({ block: 'nearest' });
    element.focus({ preventScroll: true });
  }, [target]);

  useEffect(() => {
    const location = replayLocation(window.location.search, window.location.hash, t0, t1, eventTimes);
    setTime(location.time);
    setPanel(location.panel as Panel);
    if (location.target) {
      setShareTarget(location.target);
      setTarget({ id: location.target });
    }
  }, [t0, t1, eventTimes]);

  function selectPanel(nextPanel: Panel) {
    if (panel === nextPanel) return;
    setRunning(false);
    setPanel(nextPanel);
    const section = nextPanel === 'events' ? 'evidence' : nextPanel === 'coverage' ? 'coverage' : undefined;
    setShareTarget(section);
    history.replaceState(history.state, '', replaySharePath(window.location.pathname, time, section));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function seek(next: number) {
    setRunning(false);
    setTime(bound(next, t0, t1));
    if (shareTarget?.startsWith('withdrawal-')) setShareTarget('evidence');
  }

  function open(id: string, next: number, nextPanel: Panel) {
    seek(next);
    setPanel(nextPanel);
    setShareTarget(id);
    history.replaceState(history.state, '', replaySharePath(window.location.pathname, bound(next, t0, t1), id));
    setTarget({ id });
  }

  return (
    <Context.Provider value={{ time, t0, t1, seek, open }}>
      <div className="terminal-session" data-panel={panel}>
        <div className="terminal-dock">
        <div className="terminal-toolbar container" aria-label="Replay controls" role="group">
          <span className="terminal-mode">Replay</span>
          <div className="terminal-transport">
            <button type="button" aria-label="Go to start" onClick={() => seek(t0)}><svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M4 3v10m8-9-5 4 5 4V4Z" stroke="currentColor" strokeLinejoin="round"/></svg></button>
            <button type="button" className="terminal-play" aria-label={running && !ended ? 'Pause replay' : 'Play replay'} onClick={() => {
              if (running && !ended) { setRunning(false); return; }
              if (ended) setTime(t0);
              if (shareTarget?.startsWith('withdrawal-')) setShareTarget('evidence');
              setRunning(true);
            }}>{running && !ended ? 'Pause' : 'Play'}</button>
            <button type="button" aria-label="Go to end" onClick={() => seek(t1)}><svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M12 3v10M4 4l5 4-5 4V4Z" stroke="currentColor" strokeLinejoin="round"/></svg></button>
            <label className="sr-only" htmlFor="replay-speed">Playback speed</label>
            <select id="replay-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value) as Speed)}><option value="1">1×</option><option value="4">4×</option><option value="16">16×</option></select>
          </div>
          <input type="range" min={t0} max={t1} step={1} value={Math.floor(time)} aria-label="Replay time" aria-valuetext={clock(time) + ' UTC'} onChange={e => seek(Number(e.target.value))} />
          <span className="terminal-clock">{clock(time)} <small>UTC</small></span>
          <CopyAction label="Copy link at cursor" shortLabel="Copy link" replay replayTime={time} replayTarget={shareTarget} />
        </div>
        <div className="terminal-tabs container" role="group" aria-label="Workspace panels">
          {(['chart', 'events', 'coverage'] as const).map(name => (
            <button key={name} type="button" aria-pressed={name === panel} aria-controls={name === 'events' ? 'evidence' : name} onClick={() => selectPanel(name)}>{name === 'events' ? 'Evidence' : name[0].toUpperCase() + name.slice(1)}</button>
          ))}
        </div>
        </div>
        {children}
      </div>
    </Context.Provider>
  );
}

export function ReplayJump({ id, time, panel = 'events', children, className }: { id: string; time: number; panel?: Panel; children: ReactNode; className?: string }) {
  const session = useReplaySession();
  const destination = panel === 'coverage' ? session?.time : time;
  return <a className={className} href={replaySharePath('', destination, id)} onClick={e => {
    if (session && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) { e.preventDefault(); session.open(id, panel === 'coverage' ? session.time : time, panel); }
  }}>{children}</a>;
}

export function EventStatus({ time, children }: { time: number; children: ReactNode }) {
  const session = useReplaySession();
  const reached = !session || session.time >= time;
  return <span className="terminal-event-status" data-reached={reached}>{children} <span>{reached ? 'Reached' : 'Ahead of cursor'}</span></span>;
}

export function EventEvidence({ time, children }: { time: number; children: ReactNode }) {
  const session = useReplaySession();
  return !session || session.time >= time ? children : <p className="chart-note">Transaction amounts will appear when the cursor reaches this event.</p>;
}

const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const compactUsd = (amount: number) => amount >= 100_000 ? `$${compactNumber.format(amount)}` : usd(amount);

export function MarketReadout({ candles, step }: { candles: { t: number; o: number; c: number; v: number }[]; step: number }) {
  const replay = useReplaySession();
  const shown = replay ? candles.filter(c => c.t >= replay.t0 && c.t + step <= replay.time) : candles;
  const open = shown[0]?.o;
  const close = shown.at(-1)?.c;
  const pct = open && close != null ? (close / open - 1) * 100 : null;
  const volume = shown.reduce((total, c) => total + c.v, 0);
  return <>
    <div className="kpi"><p className="k">Move to cursor</p><p className="v" data-direction={pct == null || pct === 0 ? undefined : pct > 0 ? 'up' : 'down'}>{pct == null ? '—' : `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`}</p></div>
    <div className="kpi"><p className="k">Volume to cursor</p><p className="v">{shown.length ? (volume >= 100_000 ? compactUsd(volume) : '$' + Math.round(volume).toLocaleString('en-US')) : '—'}</p></div>
  </>;
}

export function WithdrawalReadout({ events, covered }: { events: { t: number; estimate: number | null }[]; covered: boolean }) {
  const replay = useReplaySession();
  const reached = replay ? events.filter(event => event.t <= replay.time) : events;
  const estimate = reached.reduce<number | null>((sum, event) => sum == null || event.estimate == null ? null : sum + event.estimate, 0);
  const value = reached.length === 0 ? (events.length ? 'Not reached' : covered ? 'None' : 'Unknown') :
    estimate == null ? `${reached.length} event${reached.length > 1 ? 's' : ''}` : `≈ ${compactUsd(estimate)}`;
  return <div className="kpi">
    <p className="k">Verified withdrawal</p><p className="v" title={reached.length && estimate != null ? `Approximately ${usd(estimate)}` : undefined}>{value}</p>
    {!covered && <p className="s">Window coverage incomplete</p>}
  </div>;
}
