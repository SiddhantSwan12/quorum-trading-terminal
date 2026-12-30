import { indiaDeliveryCharges } from './charges.js';

// A deliberately small, auditable strategy engine. Signals use completed closes;
// executions use the following bar's open. No order touches the paper account.
// costModel 'bps' charges commissionBps on every fill; 'in-delivery' charges Indian delivery
// charges (lib/charges.js) with `brokerage` rupees per order and `dp` rupees per sale.
export function smaCrossover(bars, options = {}) {
  const { fast = 20, slow = 50, capital = 100000, commissionBps = 5, slippageBps = 5, start = null, end = null,
    costModel = 'bps', brokerage = 0, dp = undefined } = options;
  if (!Number.isInteger(fast) || !Number.isInteger(slow) || fast < 2 || slow <= fast || slow > 500) throw new Error('Use whole SMA periods with 2 ≤ fast < slow ≤ 500.');
  if (!Number.isFinite(capital) || capital <= 0) throw new Error('Starting capital must be greater than zero.');
  if (![commissionBps, slippageBps].every((v) => Number.isFinite(v) && v >= 0 && v <= 1000)) throw new Error('Commission and slippage must each be from 0 to 1,000 basis points.');
  if (costModel !== 'bps' && costModel !== 'in-delivery') throw new Error('Unknown cost model.');
  if (![brokerage, dp ?? 0].every((v) => Number.isFinite(v) && v >= 0 && v <= 1000)) throw new Error('Brokerage and DP charge must each be from 0 to 1,000 rupees.');
  if (!Array.isArray(bars)) throw new Error('Price history is required.');
  let previous = -Infinity;
  for (const b of bars) {
    if (![b.time, b.open, b.close].every(Number.isFinite) || b.open <= 0 || b.close <= 0 || b.time <= previous) throw new Error('History needs positive prices and unique dates in chronological order.');
    previous = b.time;
  }
  const begin = start == null || start === '' ? -Infinity : Date.parse(`${start}T00:00:00Z`) / 1000;
  const finish = end == null || end === '' ? Infinity : Date.parse(`${end}T00:00:00Z`) / 1000;
  if (Number.isNaN(begin) || Number.isNaN(finish) || begin > finish) throw new Error('Choose a valid start date on or before the end date.');
  const fees = commissionBps / 10000;
  const slip = slippageBps / 10000;
  const breakdown = {};
  // Charges for one fill. India's are itemised and summed into the breakdown when `book` is set.
  const charge = (side, value, book = false) => {
    if (costModel === 'bps') return value * fees;
    const c = indiaDeliveryCharges(side, value, { brokerage, dp });
    if (book) for (const [k, v] of Object.entries(c)) if (k !== 'total') breakdown[k] = (breakdown[k] ?? 0) + v;
    return c.total;
  };
  // The most whole shares `cash` buys at `px` including charges (fixed per-order fees included).
  const affordable = (cash, px) => {
    if (!(cash > 0)) return 0;
    let qty = Math.floor(cash / (px * (1 + charge('buy', cash) / cash)));
    while (qty > 0 && qty * px + charge('buy', qty * px) > cash) qty--;
    while ((qty + 1) * px + charge('buy', (qty + 1) * px) <= cash) qty++;
    return Math.max(0, qty);
  };
  const fastValues = averages(bars, fast);
  const slowValues = averages(bars, slow);
  const curve = [];
  const fills = [];
  const trades = [];
  let cash = capital;
  let shares = 0;
  let entry = null;
  let pending = null;
  let totalFees = 0;
  let exposed = 0;
  let peak = capital;
  let maxDrawdown = 0;
  let benchmarkCash = capital;
  let benchmarkShares = 0;
  let initialized = false;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b.time < begin || b.time > finish) continue;
    if (!initialized) {
      const bp = b.open * (1 + slip);
      benchmarkShares = affordable(capital, bp);
      benchmarkCash -= benchmarkShares * bp + (benchmarkShares ? charge('buy', benchmarkShares * bp) : 0);
      initialized = true;
    }
    // Only yesterday's signal may act at this open. A final-bar signal is never filled.
    if (pending === 'buy' && shares === 0) {
      const fillPrice = b.open * (1 + slip);
      const qty = affordable(cash, fillPrice);
      if (qty > 0) {
        const commission = charge('buy', qty * fillPrice, true);
        cash -= qty * fillPrice + commission;
        shares = qty;
        entry = { time: b.time, price: fillPrice, shares: qty, commission, cost: qty * fillPrice + commission };
        totalFees += commission;
        fills.push({ time: b.time, signalTime: bars[i - 1].time, side: 'buy', shares: qty, price: fillPrice, commission });
      }
    } else if (pending === 'sell' && shares > 0) {
      const fillPrice = b.open * (1 - slip);
      const commission = charge('sell', shares * fillPrice, true);
      const proceeds = shares * fillPrice - commission;
      const pnl = proceeds - entry.cost;
      cash += proceeds;
      totalFees += commission;
      fills.push({ time: b.time, signalTime: bars[i - 1].time, side: 'sell', shares, price: fillPrice, commission });
      trades.push({ entryTime: entry.time, exitTime: b.time, shares, entryPrice: entry.price, exitPrice: fillPrice, pnl, return: pnl / entry.cost, commission: entry.commission + commission });
      shares = 0;
      entry = null;
    }
    pending = null;
    if (shares > 0) exposed++;
    const equity = cash + shares * b.close;
    peak = Math.max(peak, equity);
    const drawdown = equity / peak - 1;
    maxDrawdown = Math.min(maxDrawdown, drawdown);
    curve.push({ time: b.time, equity, benchmark: benchmarkCash + benchmarkShares * b.close, drawdown, shares });
    // We require an actual crossing and at least slow+1 observations, including warm-up.
    if (i >= slow && fastValues[i - 1] != null && slowValues[i - 1] != null) {
      if (fastValues[i - 1] <= slowValues[i - 1] && fastValues[i] > slowValues[i]) pending = 'buy';
      else if (fastValues[i - 1] >= slowValues[i - 1] && fastValues[i] < slowValues[i]) pending = 'sell';
    }
  }
  const last = curve[curve.length - 1];
  const wins = trades.filter((t) => t.pnl > 0).length;
  return {
    curve, trades, fills, capital, finalEquity: last?.equity ?? capital,
    return: last ? last.equity / capital - 1 : 0,
    benchmarkReturn: last ? last.benchmark / capital - 1 : 0,
    maxDrawdown, wins, winRate: trades.length ? wins / trades.length : null,
    exposure: curve.length ? exposed / curve.length : 0,
    totalFees, cash, shares, costModel, chargeBreakdown: costModel === 'bps' ? null : breakdown,
    openPosition: entry ? { ...entry, unrealised: shares * bars.find((b) => b.time === last.time).close - entry.cost } : null,
    warmupBars: Math.min(slow, bars.length),
    insufficient: bars.length <= slow,
  };
}

function averages(bars, period) {
  let sum = 0;
  return bars.map((b, i) => {
    sum += b.close;
    if (i >= period) sum -= bars[i - period].close;
    return i >= period - 1 ? sum / period : null;
  });
}
