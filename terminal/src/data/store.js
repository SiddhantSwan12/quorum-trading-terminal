// App state: the selected symbol, the paper account's own orders and fills, and agent runs.
// Market data lives in market.js; this file holds what the trader did.
import { useSyncExternalStore } from 'react';
import { market, subscribe as subscribeMarket, getVersion, orderBook, notify, tickSize } from './market.js';
import { BY_SYMBOL } from './universe.js';
import { replay, snapshot } from './account.js';
import { gate } from '../lib/discipline.js';
import { price as fmtPrice, money, int } from '../lib/format.js';
import { round2 } from '../lib/rng.js';
import { indiaDeliveryCharges } from '../lib/charges.js';
import { readPersistentAlerts, savePersistentAlert, deletePersistentAlert } from '../lib/alerts-client.js';

const KEY = 'quorum-terminal-v2';

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
function save() {
  try {
    const { runs, watchMarket, watch, limits, alerts, alertLog, alertDeletes, notes, chart, drawings } = state;
    const realRuns = Object.fromEntries(Object.entries(runs).filter(([, r]) => !r.sample && r.status === 'done'));
    // Parked items are written back as they were, so a reload before their symbols load loses nothing.
    const userFills = [...state.userFills, ...parked.userFills];
    const openOrders = [...state.openOrders, ...parked.openOrders];
    const selected = parked.selected ?? state.selected;
    localStorage.setItem(KEY, JSON.stringify({ userFills, openOrders, runs: realRuns, selected, watchMarket, watch, limits, alerts, alertLog: alertLog.slice(-100), alertDeletes, notes, chart, drawings }));
  } catch {
    /* storage can be unavailable; the session still works */
  }
}

const saved = load();
const sessionDate = (symbol) => market.sessionOf(symbol).date;

// Fills, orders and the selection on companies added through search: those symbols only register
// once the live feed loads them (live.js), after this module has run. They wait here until then.
const parked = {
  userFills: (saved.userFills ?? []).filter((f) => !BY_SYMBOL[f.symbol]),
  openOrders: (saved.openOrders ?? []).filter((o) => !BY_SYMBOL[o.symbol]),
  selected: saved.selected && !BY_SYMBOL[saved.selected] ? saved.selected : null,
};

const state = {
  selected: BY_SYMBOL[saved.selected] ? saved.selected : 'NVDA',
  watchMarket: saved.watchMarket ?? 'US',
  // Every price chart: type, interval and period, indicators and scale; and the trader's lines per symbol.
  chart: { style: 'candles', interval: '1d', period: '1y', indicators: ['sma50'], log: false, ...(saved.chart ?? {}) },
  drawings: saved.drawings ?? {},
  watch: { US: [], IN: [], ...(saved.watch ?? {}) }, // symbols the trader added to the overview watchlist
  userFills: (saved.userFills ?? []).filter((f) => BY_SYMBOL[f.symbol]),
  openOrders: (saved.openOrders ?? []).filter((o) => BY_SYMBOL[o.symbol] && o.date === sessionDate(o.symbol)),
  runs: saved.runs ?? {},
  server: { checked: false, ok: false, tradingagents: false, llm: false, feed: false },
  // Alerts the trader set, the ones that fired, and journal notes keyed by fill id or 'pos:SYMBOL'.
  alerts: (saved.alerts ?? []).map((a) => !a.firedAt && !a.persistent ? { ...a, syncPending: true } : a),
  alertLog: saved.alertLog ?? [],
  alertDeletes: saved.alertDeletes ?? [],
  alertMonitor: { connected: false, running: false, syncing: false, error: null },
  notes: saved.notes ?? {},
  // The discipline limits the order ticket enforces on new buys. Fractions of net liquidation.
  limits: { riskPerTrade: 0.01, maxPosition: 0.2, maxSector: 0.35, dailyLoss: 0.02, losingStreak: 3, requireStop: true, ...(saved.limits ?? {}) },
  flash: null, // the last order confirmation
  ticket: null, // { symbol, side?, limit?, nonce } a request to prefill the order ticket
  version: 0,
};

const listeners = new Set();
function emit() {
  state.version++;
  for (const fn of listeners) fn();
}
export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getState = () => state;
export const allFills = () => [...state.userFills].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

/** Re-render on market ticks and on state changes. */
export function useTerminal() {
  useSyncExternalStore(subscribeMarket, getVersion);
  useSyncExternalStore(subscribeState, () => state.version);
  return state;
}

export function select(symbol) {
  if (!BY_SYMBOL[symbol]) return;
  parked.selected = null; // the trader's own choice replaces a selection still waiting to load
  state.selected = symbol;
  state.watchMarket = BY_SYMBOL[symbol].market;
  save();
  emit();
}

export function setLimits(patch) {
  state.limits = { ...state.limits, ...patch };
  save();
  emit();
}

/** Add a symbol to, or remove it from, the overview watchlist of its market. */
export function toggleWatch(symbol) {
  const u = BY_SYMBOL[symbol];
  if (!u) return;
  const list = state.watch[u.market] ?? [];
  state.watch = { ...state.watch, [u.market]: list.includes(symbol) ? list.filter((s) => s !== symbol) : [...list, symbol] };
  state.flash = { id: symbol + Date.now(), text: list.includes(symbol) ? `${u.code ?? symbol} removed from the watchlist` : `${u.code ?? symbol} added to the ${u.market === 'IN' ? 'India' : 'US'} watchlist` };
  save();
  emit();
}

export function setChart(patch) {
  state.chart = { ...state.chart, ...patch };
  save();
  emit();
}
export function addDrawing(symbol, d) {
  state.drawings = { ...state.drawings, [symbol]: [...(state.drawings[symbol] ?? []), d] };
  save();
  emit();
}
export function removeLastDrawing(symbol) {
  const list = state.drawings[symbol] ?? [];
  if (!list.length) return;
  state.drawings = { ...state.drawings, [symbol]: list.slice(0, -1) };
  save();
  emit();
}
export function clearDrawings(symbol) {
  const next = { ...state.drawings };
  delete next[symbol];
  state.drawings = next;
  save();
  emit();
}

export function setWatchMarket(mk) {
  state.watchMarket = mk;
  save();
  emit();
}

/** Ask the order ticket to take a side and a limit price (a click on the book). */
export function prefillTicket(fields) {
  state.ticket = { ...fields, nonce: Date.now() };
  emit();
}

/** Bring parked fills, orders and the selection back once their symbols have registered and loaded bars. */
export function adoptLoadedSymbols() {
  const ready = (s) => BY_SYMBOL[s] && market.symbols[s]?.daily?.length;
  const fills = parked.userFills.filter((f) => ready(f.symbol));
  const orders = parked.openOrders.filter((o) => ready(o.symbol));
  const pick = parked.selected && ready(parked.selected) ? parked.selected : null;
  if (!fills.length && !orders.length && !pick) return;
  parked.userFills = parked.userFills.filter((f) => !ready(f.symbol));
  parked.openOrders = parked.openOrders.filter((o) => !ready(o.symbol));
  state.userFills = [...state.userFills, ...fills];
  // Same rule as at load: a resting order lasts for its session only.
  state.openOrders = [...state.openOrders, ...orders.filter((o) => o.date === sessionDate(o.symbol))];
  if (pick) { parked.selected = null; state.selected = pick; state.watchMarket = BY_SYMBOL[pick].market; }
  save();
  emit();
}

export function setServer(info) {
  state.server = { ...state.server, ...info, checked: true };
  emit();
}

/**
 * Charges on a paper fill: Indian delivery charges (lib/charges.js, no brokerage) for NSE/BSE listings, none
 * for US ones. The DP charge is levied once per company per day of sale, so a second sale that day skips it.
 */
export function estimateCharges(symbol, side, value) {
  if (BY_SYMBOL[symbol]?.market !== 'IN' || !(value > 0)) return 0;
  const date = sessionDate(symbol);
  const soldToday = state.userFills.some((f) => f.symbol === symbol && f.side === 'sell' && f.date === date && f.charges != null);
  return round2(indiaDeliveryCharges(side, value, soldToday ? { dp: 0 } : {}).total);
}
const chargeNote = (charges, ccy) => (charges ? `, charges ${money(charges, { ccy })}` : '');

let seq = 1;
const nowHHMM = (symbol) => {
  const s = market.clockSec(BY_SYMBOL[symbol].market);
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
};

/**
 * Place a paper order. Returns { ok, message }. Long only: a sale is capped at the shares held.
 * Market orders fill at once against the simulated book; limit orders rest until the book crosses.
 */
export function placeOrder({ symbol, side, type, qty, limit, stop = 0 }) {
  const u = BY_SYMBOL[symbol];
  qty = Math.floor(Number(qty));
  if (!qty || qty < 1) return { ok: false, message: 'Enter a quantity of 1 share or more.' };
  if (type === 'limit' && !(Number(limit) > 0)) return { ok: false, message: 'Enter a limit price above 0.' };
  if (!market.isOpen(u.market)) return { ok: false, message: `${u.exchange} is closed. Orders open again at ${u.market === 'IN' ? '09:15 IST' : '09:30 ET'}.` };
  const fills = allFills();
  const { pos, cash, closed } = replay(fills);
  if (side === 'buy') {
    const entry = type === 'market' ? orderBook(symbol).asks[0].price : Number(limit);
    const failed = gate({ symbol, side, qty, entry, stop, acct: snapshot(fills), closed, limits: state.limits }).filter((c) => !c.ok && c.blocking);
    if (failed.length) return { ok: false, message: `Blocked by the pre-trade gate: ${failed[0].text}.` };
  }
  const held = pos[symbol]?.qty ?? 0;
  const resting = state.openOrders.filter((o) => o.symbol === symbol && o.side === 'sell').reduce((a, o) => a + o.qty, 0);
  if (side === 'sell' && qty > held - resting) {
    return { ok: false, message: `You hold ${int(held)} ${u.code ?? symbol}${resting ? `, ${int(resting)} already on sell orders` : ''}. Sell ${int(Math.max(0, held - resting))} or fewer.` };
  }
  const book = orderBook(symbol);
  const tk = tickSize(symbol, book.mid);
  // Live mode fills at the last trade: Yahoo's bid/ask is a delayed snapshot, not a tradable quote.
  const touchFor = (sd) => (market.mode === 'live' ? market.symbols[symbol].last : sd === 'buy' ? book.asks[0].price : book.bids[0].price);
  let px = type === 'market' ? touchFor(side) : round2(Math.round(Number(limit) / tk) * tk);
  if (type === 'limit' && Math.abs(px - Number(limit)) > 1e-9) {
    return { ok: false, message: `${u.exchange} prices move in steps of ${fmtPrice(tk, u.ccy)}. Nearest: ${fmtPrice(px, u.ccy)}.` };
  }
  const value = qty * px;
  const needed = value + (side === 'buy' ? estimateCharges(symbol, 'buy', value) : 0);
  if (side === 'buy' && needed > cash[u.ccy]) {
    return { ok: false, message: `That needs ${money(needed, { ccy: u.ccy })} with charges and the account has ${money(cash[u.ccy], { ccy: u.ccy })} in ${u.ccy} cash.` };
  }
  const id = `O${Date.now().toString(36).toUpperCase()}${seq++}`;
  const code = u.code ?? symbol;
  // A limit that crosses the book fills now, at the better of its price and the touch.
  const touch = touchFor(side);
  const marketable = type === 'limit' && (side === 'buy' ? px >= touch : px <= touch);
  if (marketable) px = touch;
  if (type === 'market' || marketable) {
    const charges = estimateCharges(symbol, side, round2(qty * px));
    state.userFills.push({ id, date: sessionDate(symbol), time: nowHHMM(symbol), symbol, side, qty, price: px, charges });
    state.flash = { id, text: `${side === 'buy' ? 'Bought' : 'Sold'} ${int(qty)} ${code} at ${fmtPrice(px, u.ccy)}${chargeNote(charges, u.ccy)}${marketable ? ' (limit crossed the book)' : ''}` };
  } else {
    state.openOrders.push({ id, date: sessionDate(symbol), time: nowHHMM(symbol), symbol, side, qty, limit: px });
    state.flash = { id, text: `Limit ${side} ${int(qty)} ${code} at ${fmtPrice(px, u.ccy)} placed` };
  }
  save();
  emit();
  return { ok: true, message: state.flash.text };
}

export function cancelOrder(id) {
  state.openOrders = state.openOrders.filter((o) => o.id !== id);
  state.flash = { id, text: 'Order cancelled' };
  save();
  emit();
}

/** Called on every tick: fill resting limits the book has crossed. */
export function matchOrders() {
  if (!state.openOrders.length) return;
  let changed = false;
  state.openOrders = state.openOrders.filter((o) => {
    const b = orderBook(o.symbol);
    const live = market.mode === 'live';
    const touch = live ? market.symbols[o.symbol].last : o.side === 'buy' ? b.asks[0].price : b.bids[0].price;
    const crossed = o.side === 'buy' ? touch <= o.limit : touch >= o.limit;
    if (!crossed) return true;
    const u = BY_SYMBOL[o.symbol];
    const px = o.side === 'buy' ? Math.min(o.limit, touch) : Math.max(o.limit, touch);
    const charges = estimateCharges(o.symbol, o.side, round2(o.qty * px));
    state.userFills.push({ id: o.id, date: sessionDate(o.symbol), time: nowHHMM(o.symbol), symbol: o.symbol, side: o.side, qty: o.qty, price: px, charges });
    state.flash = { id: o.id, text: `Limit filled: ${o.side === 'buy' ? 'bought' : 'sold'} ${int(o.qty)} ${u.code ?? o.symbol} at ${fmtPrice(px, u.ccy)}${chargeNote(charges, u.ccy)}` };
    changed = true;
    return false;
  });
  if (changed) { save(); emit(); }
}

export function setRun(symbol, run) {
  state.runs = { ...state.runs, [symbol]: run };
  if (run.status === 'done' && run.rating) {
    for (const a of state.alerts) {
      if (!a.persistent && !a.syncPending && a.symbol === symbol && a.kind === 'rating' && !a.firedAt && a.value !== run.rating) fire(a, `${BY_SYMBOL[symbol]?.code ?? symbol}: agents now say ${run.rating}, was ${a.value}`);
    }
  }
  save();
  emit();
}

// ---------------------------------------------------------------- alerts

let alertSeq = 1;
export function addAlert({ symbol, kind, value, note = '' }) {
  const id = `A${Date.now().toString(36).toUpperCase()}${alertSeq++}`;
  state.alerts = [...state.alerts, { id, symbol, kind, value, note, created: new Date().toISOString(), firedAt: null, syncPending: true }];
  save();
  emit();
  syncPersistentAlerts();
  return id;
}

export function removeAlert(id) {
  state.alertDeletes = [...new Set([...state.alertDeletes, id])];
  state.alerts = state.alerts.filter((a) => a.id !== id);
  save();
  emit();
  syncPersistentAlerts();
}

let alertSyncing = false;
let alertPollTimer = null;
let alertConnections = 0;

export async function syncPersistentAlerts() {
  if (alertSyncing) return;
  alertSyncing = true;
  state.alertMonitor = { ...state.alertMonitor, syncing: true };
  emit();
  try {
    // Idempotent imported IDs prevent duplicate alerts across retries/reloads.
    for (const id of [...state.alertDeletes]) {
      await deletePersistentAlert(id);
      state.alertDeletes = state.alertDeletes.filter((v) => v !== id);
    }
    for (const alert of [...state.alerts].filter((a) => a.syncPending && !a.firedAt)) {
      if (!state.alerts.some((a) => a.id === alert.id)) continue;
      const stored = await savePersistentAlert(alert);
      state.alerts = state.alerts.map((a) => a.id === alert.id ? stored : a);
    }
    const result = await readPersistentAlerts();
    const deleted = new Set(state.alertDeletes);
    const pending = state.alerts.filter((a) => a.syncPending && !deleted.has(a.id));
    state.alerts = [...result.alerts.filter((a) => !deleted.has(a.id) && !pending.some((p) => p.id === a.id)), ...pending];
    const previous = new Set(state.alertLog.map((e) => e.id + e.at));
    const arriving = result.events.filter((e) => !previous.has(e.id + e.at));
    const merged = new Map([...state.alertLog, ...result.events].map((e) => [e.id + e.at, e]));
    state.alertLog = [...merged.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-100);
    // Do not replay old inbox notifications on the initial connection.
    if (state.alertMonitor.connected && arriving.length) {
      const latest = arriving[0];
      state.flash = { id: latest.id + latest.at, text: latest.text };
      try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Quorum alert', { body: latest.text }); } catch { /* browser notification optional */ }
    }
    state.alertMonitor = { ...result.monitor, connected: true, error: null, syncedAt: new Date().toISOString(), syncing: false };
    save();
  } catch (error) {
    state.alertMonitor = { ...state.alertMonitor, connected: false, running: false, syncing: false, error: error.message || 'Alert service unavailable.' };
    save();
  } finally {
    alertSyncing = false;
    emit();
  }
}

/** The backend keeps monitoring when all browser tabs are closed. */
export function connectPersistentAlerts() {
  alertConnections++;
  if (!alertPollTimer) {
    syncPersistentAlerts();
    alertPollTimer = setInterval(syncPersistentAlerts, 15000);
  }
  return () => {
    alertConnections = Math.max(0, alertConnections - 1);
    if (!alertConnections) { clearInterval(alertPollTimer); alertPollTimer = null; }
  };
}

function fire(alert, text) {
  alert.firedAt = new Date().toISOString();
  state.alerts = state.alerts.map((a) => (a.id === alert.id ? { ...alert } : a));
  state.alertLog = [...state.alertLog, { id: alert.id, at: alert.firedAt, symbol: alert.symbol, text }].slice(-100);
  state.flash = { id: alert.id + alert.firedAt, text };
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Quorum', { body: text }); } catch { /* blocked */ }
}

/** Called every tick: price and results-date alerts that have not fired yet. */
export function evaluateAlerts() {
  if (!state.alerts.length) return;
  const today = new Date().toISOString().slice(0, 10);
  let changed = false;
  for (const a of state.alerts) {
    if (a.persistent || a.syncPending || a.firedAt || !market.symbols[a.symbol]) continue;
    const u = BY_SYMBOL[a.symbol];
    const last = market.symbols[a.symbol].last;
    const code = u?.code ?? a.symbol;
    if (a.kind === 'above' && last >= a.value) { fire(a, `${code} is ${fmtPrice(last, u.ccy)}, above your ${fmtPrice(a.value, u.ccy)}`); changed = true; }
    else if (a.kind === 'below' && last <= a.value) { fire(a, `${code} is ${fmtPrice(last, u.ccy)}, below your ${fmtPrice(a.value, u.ccy)}`); changed = true; }
    else if (a.kind === 'results' && a.value) {
      const days = Math.round((Date.parse(a.value) - Date.parse(today)) / 86400000);
      if (days <= 3) { fire(a, days < 0 ? `${code} reported results on ${a.value}` : days === 0 ? `${code} reports results today` : `${code} reports results in ${days} day${days > 1 ? 's' : ''}, ${a.value}`); changed = true; }
    }
  }
  if (changed) { save(); emit(); }
}

// ---------------------------------------------------------------- journal

export function setNote(key, patch) {
  state.notes = { ...state.notes, [key]: { ...(state.notes[key] ?? {}), ...patch, updated: new Date().toISOString() } };
  save();
  emit();
}

export { notify };
