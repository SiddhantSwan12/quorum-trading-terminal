// Kronos projections from the server: one per symbol per completed daily bar. Nothing in simulated mode.
import { useEffect, useState } from 'react';
import { getForecast } from '../lib/api.js';
import { market } from './market.js';

const cache = new Map(); // key -> { loading } | { doc } | { error }
const listeners = new Set(); // every mounted caller, told when any projection lands

function keyFor(symbol) {
  const s = market.symbols[symbol];
  const asOf = s?.daily?.[s.daily.length - 1]?.date;
  return asOf ? `${symbol}:${asOf}` : null;
}

/** null while nothing applies, { loading } while the server computes, then { doc } or { error }. */
export function useForecast(symbol) {
  const key = market.mode === 'live' ? keyFor(symbol) : null;
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  useEffect(() => {
    if (!key || cache.has(key)) return;
    cache.set(key, { loading: true });
    getForecast(symbol)
      .then((doc) => cache.set(key, { doc }))
      .catch((e) => cache.set(key, { error: e.message }))
      .finally(() => { for (const fn of listeners) fn(); });
  }, [key, symbol]);
  return key ? cache.get(key) ?? null : null;
}
