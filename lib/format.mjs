// Exact formatting of on-chain integer amounts (u64 base units as decimal strings or BigInt) and UTC times.

/** formatUnits('1234567', 6) -> '1.234567'; trims trailing zeros; never goes through floating point. */
export function formatUnits(amount, decimals, { maxFraction = decimals } = {}) {
  const n = typeof amount === 'bigint' ? amount : BigInt(String(amount));
  if (n < 0n) return '-' + formatUnits(-n, decimals, { maxFraction });
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw Error('invalid decimals');
  const base = 10n ** BigInt(decimals);
  const whole = n / base;
  let frac = (n % base).toString().padStart(decimals, '0').slice(0, maxFraction).replace(/0+$/, '');
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${wholeStr}.${frac}` : wholeStr;
}

/** Amount in units as a JS number for display-only arithmetic (USD estimates); exact value stays in formatUnits. */
export function unitsToNumber(amount, decimals) {
  const n = typeof amount === 'bigint' ? amount : BigInt(String(amount));
  const base = 10n ** BigInt(decimals);
  return Number(n / base) + Number(n % base) / Number(base);
}

export function utc(t, { seconds = false } = {}) {
  const iso = new Date(t * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, seconds ? 19 : 16)} UTC`;
}

export function usd(x) {
  if (x == null || !Number.isFinite(x)) return '—';
  const abs = Math.abs(x);
  const sign = x < 0 ? '-$' : '$';
  if (abs > 0 && abs < 0.01) return sign + abs.toPrecision(4); // micro-priced tokens: keep 4 significant digits
  const digits = abs >= 1000 ? 0 : abs >= 1 ? 2 : 4;
  return sign + abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function pct(x) {
  if (x == null || !Number.isFinite(x)) return '—';
  return `${x > 0 ? '+' : ''}${x.toFixed(2)}%`;
}
