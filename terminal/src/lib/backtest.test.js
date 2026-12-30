import test from 'node:test';
import assert from 'node:assert/strict';
import { smaCrossover } from './backtest.js';
import { indiaDeliveryCharges } from './charges.js';

const bars = (closes, opens = closes) => closes.map((close, i) => ({ time: Date.UTC(2025, 0, i + 1) / 1000, open: opens[i], close }));
const config = { fast: 2, slow: 3, capital: 1000, commissionBps: 0, slippageBps: 0 };

test('executes a crossover at the following open, never the signal close', () => {
  const history = bars([9, 8, 7, 10, 11, 6, 5, 4], [9, 8, 7, 100, 12, 6, 4, 4]);
  const result = smaCrossover(history, config);
  assert.equal(result.fills[0].side, 'buy');
  assert.equal(result.fills[0].signalTime, history[3].time);
  assert.equal(result.fills[0].time, history[4].time);
  assert.equal(result.fills[0].price, 12);
  assert.equal(result.fills[0].shares, 83);
  assert.equal(result.fills[1].time, history[6].time);
  assert.equal(result.fills[1].price, 4);
  assert.equal(result.trades[0].pnl, -664);
  assert.equal(result.finalEquity, 336);
});

test('last-bar signals cannot execute and open positions stay marked, not liquidated', () => {
  assert.equal(smaCrossover(bars([9, 8, 7, 10]), config).fills.length, 0);
  const result = smaCrossover(bars([9, 8, 7, 10, 11]), config);
  assert.equal(result.fills.length, 1);
  assert.equal(result.trades.length, 0);
  assert.equal(result.winRate, null);
  assert.equal(result.shares, 90);
  assert.equal(result.finalEquity, 1000);
  assert.ok(result.openPosition);
});

test('future bars cannot change already executed fills or marked equity', () => {
  const history = bars([9, 8, 7, 10, 11, 6, 5, 4, 10, 11]);
  const prefix = smaCrossover(history.slice(0, 7), config);
  const full = smaCrossover(history, config);
  assert.deepEqual(full.curve.slice(0, 7), prefix.curve);
  assert.deepEqual(full.fills.filter((f) => f.time <= history[6].time), prefix.fills);
});

test('commission and adverse slippage reduce matched trade returns', () => {
  const history = bars([9, 8, 7, 10, 11, 6, 5, 4]);
  const plain = smaCrossover(history, config);
  const costly = smaCrossover(history, { ...config, commissionBps: 20, slippageBps: 30 });
  assert.ok(costly.totalFees > 0);
  assert.ok(costly.fills[0].price > plain.fills[0].price);
  assert.ok(costly.fills[1].price < plain.fills[1].price);
  assert.ok(costly.finalEquity < plain.finalEquity);
  assert.ok(costly.cash >= 0);
});

test('start date preserves indicator warm-up but cannot inherit a pre-window order', () => {
  const history = bars([9, 8, 7, 10, 11, 6, 5, 4]);
  const result = smaCrossover(history, { ...config, start: '2025-01-05' });
  assert.equal(result.curve.length, 4);
  assert.equal(result.fills.length, 0);
  assert.equal(result.return, 0);
});

test('short, flat and unaffordable histories remain honest', () => {
  assert.equal(smaCrossover(bars([10, 10]), config).insufficient, true);
  assert.equal(smaCrossover(bars([10, 10, 10, 10, 10]), config).fills.length, 0);
  const result = smaCrossover(bars([9, 8, 7, 10, 11]), { ...config, capital: 1 });
  assert.equal(result.fills.length, 0);
  assert.equal(result.finalEquity, 1);
  assert.equal(result.benchmarkReturn, 0);
});

test('rejects invalid costs, periods and nonchronological data', () => {
  assert.throws(() => smaCrossover([], { ...config, fast: 3 }), /periods/);
  assert.throws(() => smaCrossover([], { ...config, commissionBps: -1 }), /basis points/);
  assert.throws(() => smaCrossover(bars([1, 2]).reverse(), config), /chronological/);
  assert.throws(() => smaCrossover(bars([1, 0]), config), /positive prices/);
  assert.throws(() => smaCrossover([], { ...config, start: '2025-02-01', end: '2025-01-01' }), /start date/);
});

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('Indian delivery charges on a Rs 1 lakh buy and sell', () => {
  const buy = indiaDeliveryCharges('buy', 100000);
  near(buy.stt, 100); near(buy.stamp, 15); near(buy.exchange, 2.97); near(buy.sebi, 0.1); near(buy.dp, 0);
  near(buy.gst, 0.18 * 3.07); near(buy.total, 100 + 15 + 2.97 + 0.1 + 0.18 * 3.07);
  const sell = indiaDeliveryCharges('sell', 100000, { brokerage: 20 });
  near(sell.stamp, 0); near(sell.dp, 15.93); near(sell.gst, 0.18 * (20 + 2.97 + 0.1 + 15.93));
  near(sell.total, 20 + 100 + 2.97 + 0.1 + 15.93 + 0.18 * 39);
});

test('the Indian model charges itemised costs and never overspends cash', () => {
  const history = bars([900, 800, 700, 1000, 1100, 600, 500, 400], [900, 800, 700, 1000, 1200, 600, 400, 400]);
  const r = smaCrossover(history, { ...config, capital: 100000, costModel: 'in-delivery', brokerage: 20 });
  const [buy, sell] = r.fills;
  near(buy.commission, indiaDeliveryCharges('buy', buy.shares * buy.price, { brokerage: 20 }).total);
  near(sell.commission, indiaDeliveryCharges('sell', sell.shares * sell.price, { brokerage: 20 }).total);
  assert.equal(buy.shares, 83); // 84 shares at 1,200 plus charges would exceed Rs 1 lakh
  assert.ok(r.cash >= 0);
  near(r.totalFees, buy.commission + sell.commission);
  near(Object.values(r.chargeBreakdown).reduce((a, b) => a + b, 0), r.totalFees);
  near(r.chargeBreakdown.stt, (buy.shares * buy.price + sell.shares * sell.price) * 0.001);
});

test('rejects an unknown cost model and out-of-range rupee charges', () => {
  assert.throws(() => smaCrossover([], { ...config, costModel: 'flat' }), /cost model/);
  assert.throws(() => smaCrossover([], { ...config, costModel: 'in-delivery', dp: -1 }), /rupees/);
});
