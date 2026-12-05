// A static, procedural perspective dot surface in the Vardek "information field" idiom (cf. vardek-web hero).
// Deterministic (no randomness), server-rendered, no animation: decorative only, hidden from assistive tech.
// The surface dips where liquidity drains, as an illustration of the product idea, not a data plot.
export function DotField({ cols = 46, rows = 26, w = 640, h = 420 }: { cols?: number; rows?: number; w?: number; h?: number }) {
  const dots: string[] = [];
  for (let r = 0; r < rows; r++) {
    const depth = r / (rows - 1); // 0 = far, 1 = near
    const scale = 0.35 + 0.65 * depth;
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1) - 0.5;
      const wave = Math.sin(u * 5.2 + depth * 2.4) * 0.5 + Math.cos(u * 2.1 - depth * 3.1) * 0.35;
      const drain = -Math.exp(-((u - 0.22) ** 2) / 0.012 - ((depth - 0.62) ** 2) / 0.05) * 1.6; // the hollow
      const z = wave + drain;
      const x = w / 2 + u * w * scale * 1.05;
      const y = h * (0.12 + 0.78 * depth) - z * 34 * scale;
      const rad = (0.55 + 1.35 * depth) * (0.75 + 0.25 * Math.max(-1, Math.min(1, z)));
      if (x < 0 || x > w || y < 0 || y > h) continue;
      dots.push(`M${(x - rad).toFixed(1)} ${y.toFixed(1)}a${rad.toFixed(2)} ${rad.toFixed(2)} 0 1 0 ${(2 * rad).toFixed(2)} 0a${rad.toFixed(2)} ${rad.toFixed(2)} 0 1 0 ${(-2 * rad).toFixed(2)} 0`);
    }
  }
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      <path d={dots.join('')} fill="#f7f7f7" opacity="0.85" />
    </svg>
  );
}
