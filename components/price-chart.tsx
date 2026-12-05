'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useReplaySession } from './replay-session';

export type ChartCandle = { t: number; o: number; h: number; l: number; c: number; v: number };
export type ChartMarker = { t: number; label: string; href?: string };

type Props = {
  candles: ChartCandle[];
  step: number;
  window: { t0: number; t1: number };
  domain: { from: number; to: number }; // x range (the replay context), so trailing silence stays visible
  markers: ChartMarker[];
  priceLabel: string; // e.g. "SOL price (USD)"
};

// Drawn at the frame's real pixel width (ResizeObserver), so 11px labels stay 11px on phones.
const GAP = 12;

const fmtPrice = (x: number) => (x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(3) : x.toPrecision(4));
const fmtVol = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(1)}k` : `$${x.toFixed(0)}`);
const hhmm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
const full = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function niceTicks(min: number, max: number, n = 5) {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(+v.toPrecision(12));
  // decimals the step needs, so labels are exact and short (0.00004, not 0.00004000)
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9) + (step / mag === 2.5 ? 1 : 0));
  return { ticks: out, label: (v: number) => v.toFixed(Math.min(decimals, 12)) };
}

export function PriceChart({ candles, step, window: win, domain, markers, priceLabel }: Props) {
  const session = useReplaySession();
  const visible = session ? candles.filter(c => c.t + step <= session.time) : candles;
  const visibleMarkers = session ? markers.filter(m => m.t <= session.time) : markers;
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(960);
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(220, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = W < 600;
  const PAD = { l: narrow ? 54 : 67, r: narrow ? 9 : 14, t: 12, b: 23 };
  const PRICE_H = narrow ? 176 : 278;
  const VOL_H = narrow ? 48 : 70;
  const geo = useMemo(() => {
    const t0 = Math.min(domain.from, candles[0].t);
    const t1 = Math.max(domain.to, candles.at(-1)!.t + step);
    const lo = Math.min(...candles.map((c) => c.l));
    const hi = Math.max(...candles.map((c) => c.h));
    const pad = (hi - lo) * 0.06 || hi * 0.01;
    const yMin = lo - pad;
    const yMax = hi + pad;
    const vMax = Math.max(...candles.map((c) => c.v), 1);
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - (p - yMin) / (yMax - yMin)) * (PRICE_H - PAD.t - PAD.b);
    const vTop = PRICE_H + GAP;
    const vy = (v: number) => vTop + VOL_H - (v / vMax) * VOL_H;
    const bw = Math.max(1, ((W - PAD.l - PAD.r) * step) / (t1 - t0) * 0.62);
    const xTicks: number[] = [];
    const nTicks = Math.max(3, Math.floor((W - PAD.l - PAD.r) / 110));
    const nice = [60, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
    const tickStep = nice.find((n) => n >= step && (t1 - t0) / n <= nTicks) ?? 86400;
    for (let t = Math.ceil(t0 / tickStep) * tickStep; t < t1; t += tickStep) xTicks.push(t);
    const yt = niceTicks(yMin, yMax, W < 600 ? 4 : 5);
    return { t0, t1, x, y, vy, vTop, bw, yTicks: yt.ticks, yLabel: yt.label, vMax, xTicks };
  }, [candles, step, domain.from, domain.to, W, PRICE_H, VOL_H]);

  const total = PRICE_H + GAP + VOL_H + PAD.b;
  const h = hover == null ? null : visible[hover];
  const markerBoxes = visibleMarkers.map((m, i) => {
    const x = geo.x(m.t);
    const text = narrow ? hhmm(m.t) : m.label;
    const width = text.length * 6.4 + 19;
    const left = Math.max(0, x + width + 4 > W - PAD.r ? x - width : x);
    return { ...m, x, text, width, left, top: PAD.t + 4 + i * 22 };
  });

  function pick(clientX: number) {
    const svg = svgRef.current;
    if (!svg || visible.length === 0) return;
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    let best = 0;
    let bd = Infinity;
    visible.forEach((c, i) => { const d = Math.abs(geo.x(c.t + step / 2) - px); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  }

  return (
    <figure className="chart">
      <figcaption className="sr-only">{priceLabel} · {step / 60}-minute candles · volume below</figcaption>
      <div className="chart-frame" ref={frameRef}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${total}`}
          role="img"
          aria-label={`${priceLabel}, ${visible.length} completed candles and ${visibleMarkers.length} LP removal markers at the replay cursor. A table view follows.`}
          tabIndex={0}
          onPointerMove={(e) => { if (e.pointerType !== 'touch') pick(e.clientX); }}
          onClick={(e) => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setHover((i) => Math.min(visible.length - 1, (i ?? -1) + 1));
            if (e.key === 'ArrowLeft') setHover((i) => Math.max(0, (i ?? visible.length) - 1));
            if (e.key === 'Escape') setHover(null);
          }}
        >
          {/* replay window */}
          <rect className="win" x={geo.x(win.t0)} y={PAD.t} width={Math.max(0, geo.x(win.t1) - geo.x(win.t0))} height={geo.vTop + VOL_H - PAD.t} />
          <line className="win-edge" x1={geo.x(win.t0)} x2={geo.x(win.t0)} y1={PAD.t} y2={geo.vTop + VOL_H} />
          <line className="win-edge" x1={geo.x(win.t1)} x2={geo.x(win.t1)} y1={PAD.t} y2={geo.vTop + VOL_H} />
          
          {/* grid + axes */}
          {geo.yTicks.map((v) => (
            <g key={v}>
              <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={geo.y(v)} y2={geo.y(v)} />
              <text className="tick" x={PAD.l - 8} y={geo.y(v) + 4} textAnchor="end">{geo.yLabel(v)}</text>
            </g>
          ))}
          {geo.xTicks.map((t) => (
            <text key={t} className="tick" x={geo.x(t)} y={total - 8} textAnchor="middle">{hhmm(t)}</text>
          ))}
          <text className="tick" x={PAD.l - 8} y={geo.vTop + 10} textAnchor="end">{fmtVol(geo.vMax)}</text>
          <line className="axis" x1={PAD.l} x2={W - PAD.r} y1={geo.vTop + VOL_H} y2={geo.vTop + VOL_H} />
          {/* candles: hollow = close >= open, filled = close < open (no red/green dependence) */}
          {visible.map((c, i) => {
            const cx = geo.x(c.t + step / 2);
            const up = c.c >= c.o;
            const top = geo.y(Math.max(c.o, c.c));
            const bot = geo.y(Math.min(c.o, c.c));
            return (
              <g key={c.t} className={hover === i ? 'candle on' : 'candle'}>
                <line className="wick" x1={cx} x2={cx} y1={geo.y(c.h)} y2={geo.y(c.l)} />
                <rect className={up ? 'body up' : 'body down'} x={cx - geo.bw / 2} y={top} width={geo.bw} height={Math.max(1, bot - top)} rx={1} />
                <rect className="vol" x={cx - geo.bw / 2} y={geo.vy(c.v)} width={geo.bw} height={geo.vTop + VOL_H - geo.vy(c.v)} rx={1} />
              </g>
            );
          })}
          {/* LP removal markers: accent + icon + text label */}
          {markerBoxes.map((m, i) => (
            <g key={`${m.t}-${i}`} className="marker">
              <line x1={m.x} x2={m.x} y1={m.top + 18} y2={geo.vTop + VOL_H} />
              <rect x={m.left} y={m.top} width={m.width} height={18} rx={2} />
              <text x={m.left + 7} y={m.top + 13}>{m.text}</text>
            </g>
          ))}
          {session && <line className="terminal-playhead" x1={geo.x(session.time)} x2={geo.x(session.time)} y1={PAD.t} y2={geo.vTop + VOL_H} />}
          {h && (
            <line className="cross" x1={geo.x(h.t + step / 2)} x2={geo.x(h.t + step / 2)} y1={PAD.t} y2={geo.vTop + VOL_H} />
          )}
        </svg>
        {markerBoxes.map((m, i) => m.href && (
          <a key={`${m.t}-${i}`} className="chart-marker-link" href={`?at=${m.t}${m.href}`}
            onClick={e => {
              if (session && m.href && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
                e.preventDefault();
                session.open(m.href.slice(1), m.t, 'events');
              }
            }}
            aria-label={m.label + ': show withdrawal evidence'}
            style={{ left: `${m.left / W * 100}%`, top: `${(m.top - 4) / total * 100}%`, width: `${m.width / W * 100}%`, height: `${26 / total * 100}%` }} />
        ))}
        {h && (
          <div className="tip" role="status" aria-live="polite" style={{ left: `${(geo.x(h.t + step / 2) / W) * 100}%` }}>
            <strong>{full(h.t)}</strong>
            <span>O {fmtPrice(h.o)} · H {fmtPrice(h.h)} · L {fmtPrice(h.l)} · C {fmtPrice(h.c)}</span>
            <span>Volume {fmtVol(h.v)}</span>
          </div>
        )}
      </div>
      <details className="table-view">
        <summary>Table view ({visible.length} candles)</summary>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Candle start (UTC)</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume (USD)</th></tr></thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.t}><td>{full(c.t)}</td><td>{fmtPrice(c.o)}</td><td>{fmtPrice(c.h)}</td><td>{fmtPrice(c.l)}</td><td>{fmtPrice(c.c)}</td><td>{c.v.toFixed(0)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
