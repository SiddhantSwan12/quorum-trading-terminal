// Datasets for the interactive price chart: bars with UNIX times. Intraday times are the exchange's
// own clock written as if it were UTC, so the chart labels them in exchange time without a timezone
// library, and daily bars sit at midnight of their date. With the server up, any of Yahoo's
// intervals come from /api/bars; without it the simulated feed offers today's five-minute bars and
// a year of daily ones.
import { useEffect, useState } from 'react';
import { market } from './market.js';
import { BY_SYMBOL } from './universe.js';
import { getBarsAt } from '../lib/api.js';

export const dayStart = (date) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 1000;
export const atMinute = (date, min) => dayStart(date) + min * 60;
export const isoOf = (time) => new Date(time * 1000).toISOString().slice(0, 10);
export const minuteOf = (time) => { const d = new Date(time * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

export const INTERVALS = [
  { id: '1m', label: '1m', period: '5d' }, { id: '5m', label: '5m', period: '5d' }, { id: '15m', label: '15m', period: '1mo' },
  { id: '30m', label: '30m', period: '1mo' }, { id: '1h', label: '1h', period: '3mo' }, { id: '1d', label: '1D', period: '1y' },
  { id: '1wk', label: '1W', period: '5y' }, { id: '1mo', label: '1M', period: 'max' },
];
export const INTRADAY = new Set(['1m', '5m', '15m', '30m', '1h']);
// Range presets: an interval and the period that shows it, as the big platforms pair them.
export const RANGES = [
  { id: '1D', interval: '5m', period: '1d' }, { id: '5D', interval: '15m', period: '5d' }, { id: '1M', interval: '1h', period: '1mo' },
  { id: '3M', interval: '1h', period: '3mo' }, { id: '6M', interval: '1d', period: '6mo' }, { id: 'YTD', interval: '1d', period: 'ytd' },
  { id: '1Y', interval: '1d', period: '1y' }, { id: '5Y', interval: '1wk', period: '5y' }, { id: 'All', interval: '1mo', period: 'max' },
];

/** A year of daily candles from the feed in hand, today's session as the last bar. */
export function dailyBars(symbol) {
  const s = market.symbols[symbol];
  const session = market.sessions[BY_SYMBOL[symbol].market];
  const bars = s.daily.map((b) => ({ time: dayStart(b.date), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
  if (!s.daily.length || s.daily[s.daily.length - 1].date < session.date) {
    bars.push({ time: dayStart(session.date), open: s.open, high: s.high, low: s.low, close: s.last, volume: s.volume });
  }
  return bars;
}

/** Today's five-minute candles from the feed in hand. */
export function intradayBars(symbol) {
  const s = market.symbols[symbol];
  const date = market.sessions[BY_SYMBOL[symbol].market].date;
  return s.bars.map((b) => ({ time: atMinute(date, b.t), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
}

const cache = new Map(); // key -> { bars, at } | { error, at } | { loading }
const listeners = new Set();
const REFRESH = (interval) => (INTRADAY.has(interval) ? 60_000 : interval === '1d' ? 300_000 : 900_000);

function fetchBars(symbol, interval, period, key) {
  cache.set(key, { ...(cache.get(key) ?? {}), loading: true });
  getBarsAt(symbol, interval, period)
    .then((d) => cache.set(key, { bars: d.bars.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })), at: Date.now() }))
    .catch((e) => cache.set(key, { error: e.message, at: Date.now() }))
    .finally(() => { for (const fn of listeners) fn(); });
}

/**
 * The bars for a symbol at an interval and period. Live: from the server, refreshed while shown.
 * Simulated: today's five-minute bars for 5m and the daily bars for 1d; other intervals report why.
 */
export function useBars(symbol, interval, period) {
  const live = market.mode === 'live';
  const key = `${symbol}|${interval}|${period}`;
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  useEffect(() => {
    if (!live) return undefined;
    const hit = cache.get(key);
    if (!hit || (!hit.loading && Date.now() - hit.at > REFRESH(interval))) fetchBars(symbol, interval, period, key);
    const id = setInterval(() => fetchBars(symbol, interval, period, key), REFRESH(interval));
    return () => clearInterval(id);
  }, [live, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!live) {
    if (interval === '5m') return { bars: intradayBars(symbol), source: 'simulated' };
    if (interval === '1d') return { bars: dailyBars(symbol), source: 'simulated' };
    return { bars: null, error: `Start the server for ${interval} bars; the simulated feed has 5m and 1D.`, source: 'simulated' };
  }
  const hit = cache.get(key);
  if (!hit) return { bars: null, loading: true, source: 'live' };
  return { bars: hit.bars ?? null, error: hit.error, loading: !!hit.loading, source: 'live' };
}
