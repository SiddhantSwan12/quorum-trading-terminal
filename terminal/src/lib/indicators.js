// Indicators the Market Analyst quotes, computed from the closes on screen so the text and the chart agree.
export function sma(values, n) {
  if (values.length < n) return null;
  let s = 0;
  for (let i = values.length - n; i < values.length; i++) s += values[i];
  return s / n;
}

function emaFull(values, n) {
  const k = 2 / (n + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

export function rsi(values, n = 14) {
  if (values.length <= n) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

export function macd(values) {
  const fast = emaFull(values, 12);
  const slow = emaFull(values, 26);
  const line = fast.map((v, i) => v - slow[i]);
  const signal = emaFull(line, 9);
  const i = values.length - 1;
  return { macd: line[i], signal: signal[i], hist: line[i] - signal[i] };
}

export function atr(daily, n = 14) {
  const tr = [];
  for (let i = 1; i < daily.length; i++) {
    const b = daily[i];
    const pc = daily[i - 1].c;
    tr.push(Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)));
  }
  return sma(tr, n);
}

/* ---------- series forms for the chart: one value per bar, null until the window fills ---------- */
export function smaSeries(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}
export function emaSeries(values, n) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let e = null;
  for (let i = 0; i < values.length; i++) {
    e = e == null ? values[i] : values[i] * k + e * (1 - k);
    if (i >= n - 1) out[i] = e;
  }
  return out;
}
export function rsiSeries(values, n = 14) {
  const out = new Array(values.length).fill(null);
  let g = 0;
  let l = 0;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    const up = Math.max(d, 0);
    const dn = Math.max(-d, 0);
    if (i <= n) {
      g += up / n;
      l += dn / n;
      if (i === n) out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
  }
  return out;
}
export function macdSeries(values, fast = 12, slow = 26, sig = 9) {
  const ef = emaSeries(values, fast);
  const es = emaSeries(values, slow);
  const macd = values.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const first = macd.findIndex((v) => v != null);
  const sigVals = first >= 0 ? emaSeries(macd.slice(first), sig) : [];
  const signal = macd.map((_, i) => (first >= 0 && i >= first ? sigVals[i - first] : null));
  const hist = macd.map((v, i) => (v != null && signal[i] != null ? v - signal[i] : null));
  return { macd, signal, hist };
}
export function bollingerSeries(values, n = 20, k = 2) {
  const mid = smaSeries(values, n);
  const upper = [];
  const lower = [];
  for (let i = 0; i < values.length; i++) {
    if (mid[i] == null) { upper.push(null); lower.push(null); continue; }
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) sq += (values[j] - mid[i]) ** 2;
    const sd = Math.sqrt(sq / n);
    upper.push(mid[i] + k * sd);
    lower.push(mid[i] - k * sd);
  }
  return { mid, upper, lower };
}
/** Volume-weighted average price, restarting each session. */
export function vwapSeries(bars) {
  const out = [];
  let pv = 0;
  let v = 0;
  let day = null;
  for (const b of bars) {
    const d = Math.floor(b.time / 86400);
    if (d !== day) { day = d; pv = 0; v = 0; }
    pv += ((b.high + b.low + b.close) / 3) * (b.volume || 0);
    v += b.volume || 0;
    out.push(v ? pv / v : null);
  }
  return out;
}
export function heikinAshi(bars) {
  const out = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = i ? (out[i - 1].open + out[i - 1].close) / 2 : (b.open + b.close) / 2;
    out.push({ time: b.time, open, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close), close, volume: b.volume });
  }
  return out;
}
