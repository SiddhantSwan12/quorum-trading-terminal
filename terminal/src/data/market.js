// The market the terminal reads from. Two exchanges, each on its own clock (New York and Mumbai).
// In simulated mode every series is generated from a seed, so a reload shows the same history;
// ticks continue it. In live mode (server/app.py running) daily and intraday bars come from Yahoo
// Finance and nothing is invented except the order book, which no free feed provides.
import { UNIVERSE, BY_SYMBOL, MARKETS } from './universe.js';
import { hash, mulberry32, gauss, round2 } from '../lib/rng.js';

const HISTORY_SESSIONS = 260;

// Full-day closures inside the generated window. NSE/BSE dates are the published 2026 list.
const HOLIDAYS = {
  US: new Set(['2025-11-27', '2025-12-25', '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25']),
  IN: new Set(['2025-10-21', '2025-10-22', '2025-11-05', '2025-12-25', '2026-01-26', '2026-03-03', '2026-03-26', '2026-03-31', '2026-04-03', '2026-04-14', '2026-05-01', '2026-10-02', '2026-11-10', '2026-11-24', '2026-12-25']),
};

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
function isTradingDay(mk, dt) {
  const d = dt.getUTCDay();
  return d !== 0 && d !== 6 && !HOLIDAYS[mk].has(isoOf(dt));
}

/** Wall clock in a market's time zone: { date: '2026-10-20', sec: seconds after midnight } */
export function localNow(mk, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: MARKETS[mk].tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, sec: +get('hour') * 3600 + +get('minute') * 60 + +get('second') };
}

/** The session the terminal shows for a market, and where its clock starts. */
function pickSession(mk) {
  const { openMin, closeMin } = MARKETS[mk];
  const now = localNow(mk);
  const [y, m, d] = now.date.split('-').map(Number);
  const today = new Date(Date.UTC(y, m - 1, d));
  const inHours = now.sec >= openMin * 60 && now.sec < closeMin * 60;
  if (isTradingDay(mk, today) && inHours) return { date: now.date, startSec: now.sec, replay: false };
  // Outside market hours the simulated feed replays the last session from 85 minutes before the close.
  const dt = new Date(today);
  if (!(isTradingDay(mk, today) && now.sec >= closeMin * 60)) {
    do dt.setUTCDate(dt.getUTCDate() - 1); while (!isTradingDay(mk, dt));
  }
  return { date: isoOf(dt), startSec: (closeMin - 85) * 60, replay: true };
}

function priorSessions(mk, sessionDate, n) {
  const [y, m, d] = sessionDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const out = [];
  while (out.length < n) {
    dt.setUTCDate(dt.getUTCDate() - 1);
    if (isTradingDay(mk, dt)) out.push(isoOf(dt));
  }
  return out.reverse();
}

// U-shaped intraday volume profile over the session's five-minute bars.
const barsPerDay = (mk) => (MARKETS[mk].closeMin - MARKETS[mk].openMin) / 5;
const profile = (i, n) => 1.9 - 1.5 * Math.sin((Math.PI * (i + 0.5)) / n);
const profileSum = {};
for (const mk of Object.keys(MARKETS)) {
  const n = barsPerDay(mk);
  profileSum[mk] = Array.from({ length: n }, (_, i) => profile(i, n)).reduce((a, b) => a + b, 0);
}

/** Price increments: NSE/BSE quote in paise steps of 5 above ₹250; US stocks in cents. */
export function tickSize(symbol, price) {
  const u = BY_SYMBOL[symbol];
  if (u.market === 'IN') return price >= 250 ? 0.05 : 0.01;
  return 0.01;
}
const snap = (v, t) => round2(Math.round(v / t) * t);

function genDaily(u, dates) {
  const rand = mulberry32(hash(u.symbol + ':daily'));
  const n = dates.length;
  const drift = (rand() - 0.35) * u.sigma * 0.12;
  const rets = [];
  for (let i = 0; i < n; i++) {
    let r = drift + gauss(rand) * u.sigma;
    if (rand() < 0.012) r += gauss(rand) * u.sigma * 3; // the odd earnings-sized move
    rets.push(r);
  }
  const closes = new Array(n);
  closes[n - 1] = u.ref;
  for (let i = n - 1; i > 0; i--) closes[i - 1] = closes[i] / Math.exp(rets[i]);
  return dates.map((date, i) => {
    const c = round2(closes[i]);
    const prev = i ? closes[i - 1] : closes[0] / Math.exp(rets[0]);
    const o = round2(prev * Math.exp(gauss(rand) * u.sigma * 0.35));
    const h = round2(Math.max(o, c) * (1 + Math.abs(gauss(rand)) * u.sigma * 0.4));
    const l = round2(Math.min(o, c) * (1 - Math.abs(gauss(rand)) * u.sigma * 0.4));
    const v = Math.round(u.adv * Math.exp(gauss(rand) * 0.25) * (1 + (Math.abs(rets[i]) / u.sigma) * 0.15));
    return { date, o, h, l, c, v };
  });
}

/** Five-minute bars for the current session up to `sec` seconds after midnight. */
function genSession(u, date, prevClose, sec) {
  const mk = u.market;
  const { openMin, closeMin } = MARKETS[mk];
  const n = barsPerDay(mk);
  const rand = mulberry32(hash(u.symbol + ':' + date));
  const open = round2(prevClose * Math.exp(gauss(rand) * u.sigma * 0.3));
  const stepSigma = u.sigma / Math.sqrt(n);
  const lean = (gauss(rand) * u.sigma * 0.5) / n; // the day's lean, so sessions differ
  const bars = [];
  let p = open;
  const end = Math.min(sec, closeMin * 60);
  for (let i = 0; openMin * 60 + i * 300 < end; i++) {
    const t = openMin + i * 5;
    const frac = Math.min(1, (end - t * 60) / 300); // the last bar may be partial
    const o = p;
    const c = o * Math.exp(lean * frac + gauss(rand) * stepSigma * Math.sqrt(frac));
    const h = Math.max(o, c) * (1 + Math.abs(gauss(rand)) * stepSigma * 0.3);
    const l = Math.min(o, c) * (1 - Math.abs(gauss(rand)) * stepSigma * 0.3);
    const v = Math.round(((u.adv * profile(i, n)) / profileSum[mk]) * Math.exp(gauss(rand) * 0.3) * frac);
    bars.push({ t, o: round2(o), h: round2(h), l: round2(l), c: round2(c), v });
    p = c;
  }
  return bars;
}

/** Half-hour closes and volumes inside a past session, pinned to its open and close. */
export function bridge(u, bar) {
  const s = market.symbols[u.symbol];
  if (s.week30?.[bar.date]) return s.week30[bar.date];
  const rand = mulberry32(hash(u.symbol + ':30m:' + bar.date));
  const steps = Math.ceil((MARKETS[u.market].closeMin - MARKETS[u.market].openMin) / 30);
  const w = [0];
  for (let i = 1; i <= steps; i++) w.push(w[i - 1] + gauss(rand));
  const lo = Math.log(bar.o);
  const hi = Math.log(bar.c);
  const scale = (u.sigma / Math.sqrt(steps)) * 0.8;
  const closes = [];
  const vols = [];
  const n = barsPerDay(u.market);
  for (let i = 1; i <= steps; i++) {
    const b = w[i] - (i / steps) * w[steps];
    closes.push(round2(Math.exp(lo + (hi - lo) * (i / steps) + b * scale)));
    let share = 0;
    for (let k = (i - 1) * 6; k < Math.min(i * 6, n); k++) share += profile(k, n) / profileSum[u.market];
    vols.push(Math.round(bar.v * share));
  }
  closes[steps - 1] = bar.c;
  return { closes, vols };
}

function createMarket() {
  const sessions = {};
  const startedAt = performance.now();
  for (const mk of Object.keys(MARKETS)) sessions[mk] = pickSession(mk);
  const symbols = {};
  for (const u of UNIVERSE) {
    const session = sessions[u.market];
    const daily = genDaily(u, priorSessions(u.market, session.date, HISTORY_SESSIONS));
    const prevClose = daily[daily.length - 1].c;
    const bars = genSession(u, session.date, prevClose, session.startSec);
    symbols[u.symbol] = summarize({ symbol: u.symbol, market: u.market, daily, bars, prevClose });
  }

  const m = {
    mode: 'sim', // 'sim' | 'live'
    connecting: false, // waiting for a hosted backend: no prices are shown until it answers or fails
    progress: null, // { done, total } symbols loaded while connecting
    sessions, // per market: { date, startSec, replay }
    symbols,
    fx: { USDINR: 88.4, source: 'sample' }, // the live server replaces it with Yahoo's USDINR=X
    version: 0,
    ticks: 0,
    listeners: new Set(),
    tickRand: mulberry32(hash('ticks:' + sessions.US.date + sessions.IN.date)),
    liveSec: {},
    /** Seconds after midnight on a market's session clock. */
    clockSec(mk) {
      if (m.mode === 'live' || m.connecting) {
        // The exchange's own wall clock while its session is today's; a past session shows its close.
        const now = localNow(mk);
        return sessions[mk].date === now.date ? now.sec : MARKETS[mk].closeMin * 60;
      }
      const s = sessions[mk].startSec + (performance.now() - startedAt) / 1000;
      return Math.min(s, MARKETS[mk].closeMin * 60);
    },
    isOpen(mk) {
      const s = m.clockSec(mk);
      return s >= MARKETS[mk].openMin * 60 && s < MARKETS[mk].closeMin * 60;
    },
    /** True when the simulated replay for this market has run past the session's close. */
    sessionOf: (symbol) => sessions[BY_SYMBOL[symbol].market],
  };
  return m;
}

function summarize(s) {
  const { bars, prevClose } = s;
  const last = bars.length ? bars[bars.length - 1].c : prevClose;
  const open = bars.length ? bars[0].o : prevClose;
  let high = -Infinity;
  let low = Infinity;
  let volume = 0;
  for (const b of bars) {
    if (b.h > high) high = b.h;
    if (b.l < low) low = b.l;
    volume += b.v;
  }
  if (!bars.length) { high = low = prevClose; }
  return { ...s, last, open, high, low, volume, dir: s.dir ?? 0 };
}

export const market = createMarket();

export function subscribe(fn) {
  market.listeners.add(fn);
  return () => market.listeners.delete(fn);
}
export const getVersion = () => market.version;
export function notify() {
  market.version++;
  for (const fn of market.listeners) fn();
}

/** Stop waiting for the live feed and show whatever the terminal has. */
export function endConnecting() {
  if (!market.connecting) return;
  market.connecting = false;
  market.progress = null;
  notify();
}

/** Advance the simulated tape by one second. Not every name prints every second. */
export function tick() {
  if (market.mode !== 'sim' || market.connecting) return;
  const r = market.tickRand;
  market.ticks++;
  let moved = false;
  for (const u of UNIVERSE) {
    const mk = u.market;
    const sec = market.clockSec(mk);
    const { openMin, closeMin } = MARKETS[mk];
    const s = market.symbols[u.symbol];
    if (!s) continue; // added through search in a live session; the simulated feed has no history for it
    s.dir = 0;
    if (sec >= closeMin * 60) continue; // that market's session has closed: its tape stops
    if (r() > 0.45) continue;
    const n = barsPerDay(mk);
    const step = u.sigma / Math.sqrt((closeMin - openMin) * 60);
    const tk = tickSize(u.symbol, s.last);
    let next = snap(s.last * Math.exp(gauss(r) * step * 2.2), tk);
    if (next === s.last) next = snap(s.last + (r() < 0.5 ? -tk : tk), tk);
    const t = openMin + Math.floor((sec / 60 - openMin) / 5) * 5;
    let bar = s.bars[s.bars.length - 1];
    if (!bar || bar.t !== t) {
      bar = { t, o: s.last, h: s.last, l: s.last, c: s.last, v: 0 };
      s.bars.push(bar);
    }
    bar.c = next;
    if (next > bar.h) bar.h = next;
    if (next < bar.l) bar.l = next;
    const i = (t - openMin) / 5;
    const v = Math.round(((u.adv * profile(i, n)) / profileSum[mk] / 300) * Math.exp(gauss(r) * 0.4) * 2.2);
    bar.v += v;
    s.dir = next > s.last ? 1 : -1;
    s.last = next;
    s.volume += v;
    if (next > s.high) s.high = next;
    if (next < s.low) s.low = next;
    moved = true;
  }
  if (moved) notify();
}

/** The real top of book for a symbol, from the server's quote. */
export function setQuote(symbol, q) {
  const s = market.symbols[symbol];
  if (!s) return;
  s.quote = q;
  notify();
}

/** Replace a symbol's data with bars from the live feed; a symbol added through search starts empty. */
export function loadLive(symbol, { daily, bars, prevClose, week30 }) {
  let s = market.symbols[symbol];
  if (!s) {
    const u = BY_SYMBOL[symbol];
    if (!u) return;
    s = market.symbols[symbol] = summarize({ symbol, market: u.market, daily: [], bars: [], prevClose: prevClose ?? 0, dir: 0 });
  }
  const prevLast = s.last;
  market.symbols[symbol] = summarize({ ...s, daily: daily ?? s.daily, bars: bars ?? s.bars, prevClose: prevClose ?? s.prevClose, week30: week30 ?? s.week30 });
  const n = market.symbols[symbol];
  n.dir = n.last > prevLast ? 1 : n.last < prevLast ? -1 : 0;
}

/**
 * Lay a batch row from /api/live (today's five-minute closes) over a symbol's session bars. The batch has no
 * per-bar open or volume: a new bar opens at the previous close with no volume until the next full load.
 * Returns false when the row is for another session than the one loaded.
 */
export function applyLive(symbol, q) {
  const s = market.symbols[symbol];
  const u = BY_SYMBOL[symbol];
  if (market.mode !== 'live' || !s || !u || q.sessionDate !== market.sessions[u.market]?.date) return false;
  const bars = s.bars.map((b) => ({ ...b }));
  for (const { t, c } of q.bars ?? []) {
    const b = bars.find((x) => x.t === t);
    if (b) { b.c = c; b.h = Math.max(b.h, c); b.l = Math.min(b.l, c); continue; }
    const prev = bars.filter((x) => x.t < t).pop();
    bars.push({ t, o: prev?.c ?? c, h: c, l: c, c, v: 0 });
    bars.sort((a, b2) => a.t - b2.t);
  }
  const prevLast = s.last;
  // Last, high, low and volume come from the bars, as on a full load, so the two never disagree.
  const n = summarize({ ...s, bars });
  n.dir = n.last > prevLast ? 1 : n.last < prevLast ? -1 : 0;
  market.symbols[symbol] = n;
  return true;
}

export function quote(symbol) {
  const s = market.symbols[symbol];
  const u = BY_SYMBOL[symbol];
  const change = round2(s.last - s.prevClose);
  return {
    symbol,
    code: u.code ?? symbol,
    name: u.name,
    ccy: u.ccy,
    market: u.market,
    last: s.last,
    dir: s.dir,
    prevClose: s.prevClose,
    change,
    changePct: change / s.prevClose,
    open: s.open,
    high: s.high,
    low: s.low,
    volume: s.volume,
  };
}

/** Convert an amount in a symbol's currency to USD at the terminal's rate. */
export function toUSD(amount, ccy) {
  return ccy === 'INR' ? amount / market.fx.USDINR : amount;
}

/** 52-week range and average volume from the daily history plus today. */
export function stats(symbol) {
  const s = market.symbols[symbol];
  const yr = s.daily.slice(-251);
  let hi = s.high;
  let lo = s.low;
  for (const b of yr) { if (b.h > hi) hi = b.h; if (b.l < lo) lo = b.l; }
  const last30 = s.daily.slice(-30);
  const avgVol = last30.length ? last30.reduce((a, b) => a + b.v, 0) / last30.length : s.volume;
  return { high52: hi, low52: lo, avgVol };
}

/**
 * A price series for the chart, with volume per point where the data has it.
 * Returns { points: [{x, v, vol?, date?, t?}], domain: [x0, x1], ticks: [{x, label|date}], ref?: {v, label} }.
 * x is minutes for 1D, a session-compressed index for the rest.
 */
export function series(symbol, range) {
  const s = market.symbols[symbol];
  const u = BY_SYMBOL[symbol];
  const mk = u.market;
  const { openMin, closeMin } = MARKETS[mk];
  const sec = market.clockSec(mk);
  const session = market.sessions[mk];
  if (range === '1D') {
    const points = [{ x: openMin, v: s.bars[0]?.o ?? s.prevClose, vol: 0, t: openMin }];
    for (const b of s.bars) points.push({ x: Math.min(b.t + 5, sec / 60), v: b.c, o: b.o, h: b.h, l: b.l, vol: b.v, t: b.t });
    const ticks = [];
    const first = Math.ceil(openMin / 60);
    for (let h = first; h <= closeMin / 60; h++) {
      if (h * 60 - openMin < 20 || closeMin - h * 60 < 20) continue;
      ticks.push({ x: h * 60, label: `${pad(h)}:00` });
    }
    return { points, domain: [openMin, closeMin], ticks, ref: { v: s.prevClose, label: 'Prev close' }, unit: 'min' };
  }
  if (range === '1W') {
    const past = s.daily.slice(-4);
    const slots = Math.ceil((closeMin - openMin) / 30);
    const points = [];
    const ticks = [];
    past.forEach((bar, k) => {
      ticks.push({ x: k * slots, date: bar.date });
      points.push({ x: k * slots, v: bar.o, vol: 0, date: bar.date });
      const { closes, vols } = bridge(u, bar);
      closes.forEach((v, i) => points.push({ x: k * slots + i + 1, v, vol: vols[i], date: bar.date }));
    });
    const k = past.length;
    ticks.push({ x: k * slots, date: session.date });
    points.push({ x: k * slots, v: s.bars[0]?.o ?? s.prevClose, vol: 0, date: session.date });
    // Today's five-minute bars folded into half-hour slots.
    const half = new Map();
    for (const b of s.bars) {
      const slot = Math.floor((b.t - openMin) / 30) + 1;
      const h = half.get(slot) ?? { v: b.c, vol: 0 };
      h.v = b.c;
      h.vol += b.v;
      half.set(slot, h);
    }
    for (const [slot, h] of half) {
      const end = Math.min(slot, (sec / 60 - openMin) / 30);
      points.push({ x: k * slots + end, v: h.v, vol: h.vol, date: session.date });
    }
    return { points, domain: [0, (k + 1) * slots], ticks, unit: 'week' };
  }
  const n = range === '1M' ? 21 : 251;
  const past = s.daily.slice(-n);
  const points = past.map((b, i) => ({ x: i, v: b.c, o: b.o, h: b.h, l: b.l, vol: b.v, date: b.date }));
  points.push({ x: past.length, v: s.last, o: s.open, h: s.high, l: s.low, vol: s.volume, date: session.date });
  const ticks = [];
  if (range === '1M') {
    points.forEach((p) => {
      const dow = new Date(p.date + 'T12:00:00Z').getUTCDay();
      const prev = points[p.x - 1];
      const newWeek = !prev || dow < new Date(prev.date + 'T12:00:00Z').getUTCDay();
      if (newWeek && p.x > 0) ticks.push({ x: p.x, date: p.date });
    });
  } else {
    points.forEach((p) => {
      const prev = points[p.x - 1];
      if (prev && p.date.slice(5, 7) !== prev.date.slice(5, 7)) ticks.push({ x: p.x, date: p.date, month: true });
    });
  }
  return { points, domain: [0, points.length - 1], ticks, unit: range === '1M' ? 'day' : 'year' };
}

/**
 * Ten levels a side around the last trade. Simulated in both modes: free feeds carry no depth.
 * Sizes move with each tick so the book reads as live.
 */
export function orderBook(symbol, levels = 10) {
  const s = market.symbols[symbol];
  const u = BY_SYMBOL[symbol];
  // Live mode: Yahoo's delayed best bid and ask, one level, nothing invented.
  if (market.mode === 'live') {
    const q = s.quote;
    if (q?.bid && q?.ask) {
      return { bids: [{ price: q.bid, size: q.bidSize ?? null }], asks: [{ price: q.ask, size: q.askSize ?? null }], spread: round2(q.ask - q.bid), mid: (q.ask + q.bid) / 2, real: true, asOf: q.asOf };
    }
    const tk = tickSize(symbol, s.last);
    return { bids: [{ price: snap(s.last - tk, tk), size: null }], asks: [{ price: snap(s.last + tk, tk), size: null }], spread: 2 * tk, mid: s.last, real: false };
  }
  const rand = mulberry32(hash(symbol + ':book:' + market.ticks));
  const tk = tickSize(symbol, s.last);
  const spreadTicks = s.last / tk > 20000 ? 3 : s.last / tk > 8000 ? 2 : 1;
  const bid0 = snap(s.last - (spreadTicks > 1 ? tk : 0), tk);
  const ask0 = snap(bid0 + tk * spreadTicks, tk);
  const lot = Math.max(u.market === 'IN' ? 50 : 100, Math.round(u.adv / 2.5e5 / 50) * 50);
  const size = (i) => Math.round((lot * (0.6 + i * 0.22) * (0.5 + rand() * 1.1)) / 10) * 10;
  const step = tk * (s.last / tk > 20000 ? 5 : s.last / tk > 8000 ? 2 : 1);
  const bids = [];
  const asks = [];
  for (let i = 0; i < levels; i++) {
    bids.push({ price: snap(bid0 - i * step, tk), size: size(i) });
    asks.push({ price: snap(ask0 + i * step, tk), size: size(i) });
  }
  return { bids, asks, spread: round2(ask0 - bid0), mid: (ask0 + bid0) / 2 };
}
