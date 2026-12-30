// The bridge to TradingAgents and Yahoo Finance (server/app.py). Every call fails soft: without the
// server the terminal stays on its simulated feed and the sample runs.
const BASE = import.meta.env.VITE_API_BASE ?? '/api';
/** A hosted backend can be asleep: the first visit waits for it instead of showing simulated prices. */
export const HOSTED = BASE.startsWith('https://');

async function call(path, opts = {}) {
  const r = await fetch(BASE + path, { headers: { 'content-type': 'application/json' }, ...opts });
  if (!r.ok) {
    let detail = r.statusText;
    try { detail = (await r.json()).detail ?? detail; } catch { /* not JSON */ }
    throw new Error(detail);
  }
  return r.json();
}

export async function health() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HOSTED ? 75_000 : 2500);
    let res;
    try { res = await call('/health', { signal: ctrl.signal }); }
    finally { clearTimeout(t); }
    return { ok: true, ...res };
  } catch {
    return { ok: false, tradingagents: false, llm: false, feed: false };
  }
}

export const startRun = (symbol, date, documentIds = []) => call('/runs', { method: 'POST', body: JSON.stringify({ symbol, date, documentIds }) });
export const getRun = (id) => call(`/runs/${encodeURIComponent(id)}`);
export const getBars = (symbol) => call(`/market/${encodeURIComponent(symbol)}`);
export const getFx = () => call('/fx');
export const getLive = (symbols) => call(`/live?symbols=${encodeURIComponent(symbols.join(','))}`);
export const searchSymbols = (q) => call(`/search?q=${encodeURIComponent(q)}`);
export const getProfile = (symbol) => call(`/profile/${encodeURIComponent(symbol)}`);
export const getFundamentals = (symbol) => call(`/fundamentals/${encodeURIComponent(symbol)}`);
export const universeStatus = () => call('/universe/status');
export const screenCompanies = (params) => call('/screen?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString());
export const getPeers = (symbol) => call(`/peers/${encodeURIComponent(symbol)}`);
export const getQuote = (symbol) => call(`/quote/${encodeURIComponent(symbol)}`);
export const getLatestRun = (symbol) => call(`/runs/latest/${encodeURIComponent(symbol)}`);
export const getForecast = (symbol) => call(`/forecast/${encodeURIComponent(symbol)}`);
export const getBarsAt = (symbol, interval, period) => call(`/bars/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(interval)}&period=${encodeURIComponent(period)}`);
export const describeScreen = (text, market) => call('/screen/describe', { method: 'POST', body: JSON.stringify({ text, market }) });
