// Switch the terminal from the simulated feed to Yahoo Finance bars served by server/app.py.
// All or nothing: if any symbol fails, the terminal stays simulated rather than mixing the two.
// In live mode any listed company can be opened by name; symbols added that way are remembered.
import { market, loadLive, applyLive, notify, endConnecting } from './market.js';
import { UNIVERSE, BY_SYMBOL, registerSymbol } from './universe.js';
import { getBars, getFx, getProfile, getLive } from '../lib/api.js';
import { adoptLoadedSymbols } from './store.js';

const ADDED_KEY = 'quorum-added-symbols';

function loadAdded() {
  try { return JSON.parse(localStorage.getItem(ADDED_KEY) || '[]'); } catch { return []; }
}
function saveAdded() {
  try { localStorage.setItem(ADDED_KEY, JSON.stringify(UNIVERSE.filter((u) => u.added))); } catch { /* storage may be off */ }
}

async function pull(symbols, onProgress) {
  // Leave browser connections free for the company page and report library.
  const bars = async () => {
    const result = new Array(symbols.length);
    let next = 0, done = 0, error = null;
    await Promise.all(Array.from({ length: Math.min(3, symbols.length) }, async () => {
      while (next < symbols.length && !error) {
        const index = next++;
        try { result[index] = [symbols[index], await getBars(symbols[index])]; onProgress?.(++done, symbols.length); }
        catch (e) { error = e; }
      }
    }));
    if (error) throw error;
    return result;
  };
  const [all, fx] = await Promise.all([
    bars(),
    getFx().catch(() => null),
  ]);
  return { all, fx };
}

function apply({ all, fx }) {
  for (const [symbol, d] of all) {
    loadLive(symbol, d);
    if (d.liveSec != null) market.liveSec[d.market] = d.liveSec;
    if (d.sessionDate) market.sessions[d.market] = { date: d.sessionDate, startSec: d.liveSec, replay: false };
  }
  if (fx?.USDINR) market.fx = { USDINR: fx.USDINR, source: 'yahoo' };
}

export const isLive = () => market.mode === 'live';

/**
 * Today's prices for every symbol from the batch endpoint (about one Yahoo call per 20 symbols, where full
 * bars cost one per symbol). Returns the symbols that still need full bars: a new session, or not in the batch.
 */
async function refreshBatch(symbols) {
  const fresh = new Set();
  try {
    for (let i = 0; i < symbols.length; i += 100) {
      const { rows } = await getLive(symbols.slice(i, i + 100));
      for (const q of rows) if (applyLive(q.symbol, q)) fresh.add(q.symbol);
    }
  } catch { /* a server without /api/live, or Yahoo refusing: full bars for the rest */ }
  return symbols.filter((s) => !fresh.has(s));
}

const FULL_EVERY = 8; // every eighth refresh (about 16 minutes) reloads full bars: the batch has no per-bar OHLCV or volume

let retryTimer = null;

function showProgress(done, total) {
  if (!market.connecting) return;
  market.progress = { done, total };
  notify();
}

export async function connectLive() {
  for (const u of loadAdded()) registerSymbol(u); // symbols found through search in earlier sessions
  let data;
  try {
    data = await pull(UNIVERSE.map((u) => u.symbol), showProgress);
  } catch {
    // Keep the built-in list working even if an added symbol fails; drop the ones that do.
    try {
      data = await pull(UNIVERSE.filter((u) => !u.added).map((u) => u.symbol), showProgress);
    } catch (e) {
      // Stay simulated, say why, and try again in a minute (Yahoo rate limits pass).
      market.feedError = e.message || 'feed unavailable';
      endConnecting();
      notify();
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connectLive, 60_000);
      return;
    }
  }
  market.feedError = null;
  market.mode = 'live';
  apply(data);
  endConnecting();
  adoptLoadedSymbols(); // trades on searched-in companies, held back until their bars arrived
  notify();
  let refreshes = 0;
  setInterval(async () => {
    const symbols = UNIVERSE.filter((u) => market.symbols[u.symbol]).map((u) => u.symbol);
    try {
      const full = ++refreshes % FULL_EVERY === 0 ? symbols : await refreshBatch(symbols);
      if (full.length) apply(await pull(full));
    } catch { /* keep the last good bars; the clock shows their time */ }
    notify();
  }, 120_000);
}

const opening = new Map();

/**
 * Make any listed symbol usable: profile from Yahoo, then a year of bars. Resolves to the universe
 * entry. Rejects when the server is down or Yahoo has no such listing.
 */
export function openSymbol(symbol) {
  if (BY_SYMBOL[symbol] && market.symbols[symbol]?.daily?.length) return Promise.resolve(BY_SYMBOL[symbol]);
  if (!isLive()) return Promise.reject(new Error('Start server/app.py to open symbols outside the built-in list.'));
  if (opening.has(symbol)) return opening.get(symbol);
  const p = (async () => {
    const [profile, bars] = await Promise.all([getProfile(symbol), getBars(symbol)]);
    const entry = registerSymbol(profile);
    loadLive(symbol, bars);
    saveAdded();
    adoptLoadedSymbols();
    notify();
    return entry;
  })().finally(() => opening.delete(symbol));
  opening.set(symbol, p);
  return p;
}
