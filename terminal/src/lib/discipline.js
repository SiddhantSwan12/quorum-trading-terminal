// Risk-based sizing and the pre-trade gate, in the spirit of the position-sizer and
// pre-trade-discipline-gate playbooks: size from the risk budget and the stop, then refuse a buy
// that breaks a limit the trader set in advance. Everything is computed from the account's own
// fills and the quotes on screen; nothing here is advice.
import { BY_SYMBOL } from '../data/universe.js';
import { market, toUSD } from '../data/market.js';
import { atr } from './indicators.js';

/** A default stop two ATRs under the price, snapped to the symbol's tick. */
export function defaultStop(symbol, last) {
  const daily = market.symbols[symbol]?.daily ?? [];
  const a = daily.length > 15 ? atr(daily) : last * 0.03;
  const tick = BY_SYMBOL[symbol].market === 'IN' && last >= 250 ? 0.05 : 0.01;
  return Math.max(tick, Math.round((last - 2 * a) / tick) * tick);
}

/**
 * Shares for a long entry at `entry` with a stop at `stop`, risking `riskPct` of net liquidation.
 * Returns { shares, riskAmount (symbol ccy), perShare, riskPctUsed }.
 */
export function sizeByRisk({ symbol, entry, stop, riskPct, netLiqUSD }) {
  const u = BY_SYMBOL[symbol];
  const perShare = entry - stop;
  if (!(perShare > 0) || !(entry > 0)) return { shares: 0, riskAmount: 0, perShare: 0 };
  const budgetUSD = netLiqUSD * riskPct;
  const budget = u.ccy === 'INR' ? budgetUSD * market.fx.USDINR : budgetUSD;
  const shares = Math.floor(budget / perShare);
  return { shares, riskAmount: shares * perShare, perShare, budget };
}

/**
 * The gate: every rule a buy must pass. `acct` is the account snapshot, `closed` the closed trades
 * (oldest first). Returns [{ id, ok, text, blocking }].
 */
export function gate({ symbol, side, qty, entry, stop, acct, closed, limits }) {
  const u = BY_SYMBOL[symbol];
  const out = [];
  const add = (id, ok, text, blocking = true) => out.push({ id, ok, text, blocking });
  if (side !== 'buy') return out; // reducing risk is never gated
  const netLiq = acct.netLiq;
  const value = qty * entry;
  const valueUSD = toUSD(value, u.ccy);

  // 1. A stop, and the risk it implies.
  if (stop > 0 && stop < entry) {
    const riskUSD = toUSD((entry - stop) * qty, u.ccy);
    const ok = riskUSD <= netLiq * limits.riskPerTrade + 0.005;
    add('risk', ok, `Risk at the stop ${fmtPct(riskUSD / netLiq)} of the account; limit ${fmtPct(limits.riskPerTrade)}`);
  } else {
    add('stop', !limits.requireStop, limits.requireStop ? 'No stop set below the entry' : 'No stop set (not required)', limits.requireStop);
  }

  // 2. Concentration after the fill.
  const held = acct.positions.find((p) => p.symbol === symbol);
  const afterUSD = (held?.valueUSD ?? 0) + valueUSD;
  add('position', afterUSD <= netLiq * limits.maxPosition + 0.005, `${u.code ?? symbol} would be ${fmtPct(afterUSD / netLiq)} of the account; limit ${fmtPct(limits.maxPosition)}`);

  // 3. Sector concentration after the fill.
  if (u.sector) {
    const sectorUSD = acct.positions.filter((p) => BY_SYMBOL[p.symbol]?.sector === u.sector).reduce((a, p) => a + p.valueUSD, 0) + valueUSD;
    add('sector', sectorUSD <= netLiq * limits.maxSector + 0.005, `${u.sector} would be ${fmtPct(sectorUSD / netLiq)} of the account; limit ${fmtPct(limits.maxSector)}`);
  }

  // 4. The day's loss: no new risk after a bad day.
  const dayLoss = -acct.dayPnl / acct.prevNetLiq;
  add('daily', dayLoss < limits.dailyLoss, dayLoss >= limits.dailyLoss ? `Down ${fmtPct(dayLoss)} today; new buys stop at ${fmtPct(limits.dailyLoss)}` : `Day P&L ${acct.dayPnl >= 0 ? '+' : ''}${fmtPct(acct.dayPnl / acct.prevNetLiq)}; buys stop at a ${fmtPct(limits.dailyLoss)} loss`);

  // 5. A losing streak on closed trades: cool off.
  const recent = closed.slice(-limits.losingStreak);
  const streak = recent.length === limits.losingStreak && recent.every((t) => t.pnl < 0);
  add('streak', !streak, streak ? `Last ${limits.losingStreak} closed trades all lost; cooling off` : `No losing streak (last ${Math.min(closed.length, limits.losingStreak)} closed: ${recent.map((t) => (t.pnl >= 0 ? 'win' : 'loss')).join(', ') || 'none'})`);

  // 6. Cash: the ticket already refuses, said here for the checklist.
  add('cash', value <= acct.cash[u.ccy] + 0.005, `Costs ${u.ccy} ${value.toFixed(2)} of ${acct.cash[u.ccy].toFixed(2)} available`);
  return out;
}

const fmtPct = (v) => `${(v * 100).toFixed(1)}%`;
