// The paper account. Everything here is derived from the fills: positions, cash, realised and
// unrealised P&L and the equity curve. Nothing is typed in twice. No order leaves this browser.
// The account keeps a dollar ledger and a rupee ledger; totals convert rupees at the terminal's
// USD/INR rate, which the screen states wherever a converted total appears.
import { market, quote, orderBook, toUSD } from './market.js';
import { BY_SYMBOL } from './universe.js';
import { round2 } from '../lib/rng.js';

export const ACCOUNT = {
  id: 'PA-2207',
  name: 'Paper account',
  opened: '2026-07-01',
  deposit: { USD: 250000, INR: 5000000 },
};

// The account's own trades come from the store; nothing is invented here.

function barOn(symbol, date) {
  const daily = market.symbols[symbol].daily;
  for (let i = daily.length - 1; i >= 0; i--) if (daily[i].date <= date) return daily[i];
  return daily[0];
}

/**
 * Replay fills in order. Average-cost method; long only. `closed` lists every sale as a closed
 * trade with its realised P&L against the average cost at the time, in the symbol's currency.
 * A fill's `charges` (Indian delivery charges; absent on US fills and older ones) are paid from
 * cash: on a buy they join the cost basis, on a sale they come out of the proceeds.
 */
export function replay(fills) {
  const pos = {};
  const realized = {};
  const closed = [];
  const cash = { ...ACCOUNT.deposit };
  for (const f of fills) {
    const ccy = BY_SYMBOL[f.symbol].ccy;
    const p = (pos[f.symbol] ??= { qty: 0, cost: 0, opened: f.date });
    const value = round2(f.qty * f.price);
    const charges = f.charges ?? 0;
    if (f.side === 'buy') {
      if (p.qty === 0) p.opened = f.date;
      p.qty += f.qty;
      p.cost += value + charges;
      cash[ccy] -= value + charges;
    } else {
      const avg = p.cost / p.qty;
      const pnl = round2(value - charges - avg * f.qty);
      realized[f.symbol] = (realized[f.symbol] ?? 0) + pnl;
      closed.push({ id: f.id, date: f.date, time: f.time, symbol: f.symbol, ccy, qty: f.qty, price: f.price, avg: round2(avg), charges, pnl, pnlPct: pnl / (avg * f.qty), opened: p.opened, pnlUSD: toUSD(pnl, ccy), sample: !!f.sample });
      p.cost -= avg * f.qty;
      p.qty -= f.qty;
      cash[ccy] += value - charges;
      if (p.qty === 0) p.cost = 0;
    }
  }
  for (const k of Object.keys(cash)) cash[k] = round2(cash[k]);
  return { pos, realized, cash, closed };
}

const sessionDate = (symbol) => market.sessionOf(symbol).date;

/** The account as of now, priced at the last trade. All totals in USD unless named otherwise. */
export function snapshot(fills) {
  const { pos, realized, cash } = replay(fills);
  const todays = fills.filter((f) => f.date === sessionDate(f.symbol));
  const before = fills.filter((f) => f.date < sessionDate(f.symbol));
  const held = replay(before).pos; // shares carried into each market's session

  const positions = Object.entries(pos)
    .filter(([, p]) => p.qty > 0)
    .map(([symbol, p]) => {
      const q = quote(symbol);
      const u = BY_SYMBOL[symbol];
      const avg = p.cost / p.qty;
      const value = round2(p.qty * q.last);
      const unreal = round2(value - round2(p.cost));
      // Day P&L: shares carried in move from the prior close; today's buys from their price;
      // today's sales took their shares out at the fill price rather than the last.
      let day = (held[symbol]?.qty ?? 0) * (q.last - q.prevClose);
      for (const f of todays.filter((t) => t.symbol === symbol)) {
        day += (f.side === 'buy' ? f.qty * (q.last - f.price) : f.qty * (f.price - q.last)) - (f.charges ?? 0);
      }
      return {
        symbol, code: q.code, name: u.name, ccy: u.ccy, market: u.market,
        qty: p.qty, avg, cost: round2(p.cost), last: q.last, value, unreal, unrealPct: unreal / p.cost, day: round2(day),
        valueUSD: toUSD(value, u.ccy), unrealUSD: toUSD(unreal, u.ccy), dayUSD: toUSD(round2(day), u.ccy),
      };
    })
    .sort((a, b) => b.valueUSD - a.valueUSD);

  // Symbols closed out today still made or lost money today.
  let closedDayUSD = 0;
  for (const f of todays) {
    if (!positions.find((p) => p.symbol === f.symbol) && f.side === 'sell') {
      closedDayUSD += toUSD(f.qty * (f.price - quote(f.symbol).prevClose) - (f.charges ?? 0), BY_SYMBOL[f.symbol].ccy);
    }
  }

  const invested = { USD: 0, INR: 0 };
  for (const p of positions) invested[p.ccy] += p.value;
  const investedUSD = positions.reduce((a, p) => a + p.valueUSD, 0);
  const cashUSD = cash.USD + toUSD(cash.INR, 'INR');
  const netLiq = round2(cashUSD + investedUSD);
  for (const p of positions) p.weight = p.valueUSD / netLiq;
  const dayPnl = round2(positions.reduce((a, p) => a + p.dayUSD, 0) + closedDayUSD);
  const unrealTotal = round2(positions.reduce((a, p) => a + p.unrealUSD, 0));
  const realizedUSD = round2(Object.entries(realized).reduce((a, [s, v]) => a + toUSD(v, BY_SYMBOL[s].ccy), 0));
  const depositUSD = ACCOUNT.deposit.USD + toUSD(ACCOUNT.deposit.INR, 'INR');

  // The figures must agree with each other as displayed.
  console.assert(Math.abs(netLiq - (cashUSD + investedUSD)) < 0.006, 'net liq = cash + positions');
  console.assert(Math.abs(netLiq - depositUSD - (realizedUSD + unrealTotal)) < 0.5, 'net liq − deposit = realised + unrealised');
  for (const p of positions) console.assert(Math.abs(p.unreal - (p.value - p.cost)) < 0.006, 'unrealised = value − cost', p.symbol);

  return {
    positions, cash, cashUSD: round2(cashUSD), invested, investedUSD: round2(investedUSD), netLiq, dayPnl,
    unrealTotal, realized, realizedTotal: realizedUSD, depositUSD, prevNetLiq: round2(netLiq - dayPnl), fx: market.fx.USDINR,
  };
}

/** Daily equity in USD from the account's opening, priced at each close, plus today's live value. */
export function equityCurve(fills) {
  const dates = market.symbols.SPY.daily.map((b) => b.date).filter((d) => d >= ACCOUNT.opened);
  const out = [];
  for (const date of dates) {
    const { pos, cash } = replay(fills.filter((f) => f.date <= date));
    let value = cash.USD + toUSD(cash.INR, 'INR');
    for (const [symbol, p] of Object.entries(pos)) if (p.qty) value += toUSD(p.qty * barOn(symbol, date).c, BY_SYMBOL[symbol].ccy);
    out.push({ date, v: round2(value), spy: barOn('SPY', date).c, nifty: barOn('NIFTYBEES.NS', date).c });
  }
  const now = snapshot(fills);
  out.push({ date: market.sessions.US.date, v: now.netLiq, spy: market.symbols.SPY.last, nifty: market.symbols['NIFTYBEES.NS'].last, live: true });
  return out;
}

/** Fill a market order against the simulated book. */
export function marketPrice(symbol, side) {
  const b = orderBook(symbol);
  return side === 'buy' ? b.asks[0].price : b.bids[0].price;
}
