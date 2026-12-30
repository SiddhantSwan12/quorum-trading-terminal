import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, ACCOUNT } from './account.js';
import { indiaDeliveryCharges } from '../lib/charges.js';

const fill = (id, symbol, side, qty, price, charges) => ({ id, date: '2026-12-11', time: `10:0${id}`, symbol, side, qty, price, ...(charges == null ? {} : { charges }) });

test('Indian charges come out of cash, join the cost basis on a buy and the proceeds on a sale', () => {
  const buyC = indiaDeliveryCharges('buy', 30000).total;
  const sellC = indiaDeliveryCharges('sell', 33000).total;
  const { cash, closed, pos } = replay([fill(1, 'TCS.NS', 'buy', 10, 3000, buyC), fill(2, 'TCS.NS', 'sell', 10, 3300, sellC)]);
  assert.ok(Math.abs(cash.INR - (ACCOUNT.deposit.INR - 30000 - buyC + 33000 - sellC)) < 0.01);
  assert.equal(pos['TCS.NS'].qty, 0);
  assert.equal(closed[0].charges, sellC);
  assert.ok(Math.abs(closed[0].pnl - (3000 - buyC - sellC)) < 0.01);
});

test('a partial sale carries its share of the buy charges in the average cost', () => {
  const { pos, closed } = replay([fill(1, 'TCS.NS', 'buy', 10, 3000, 40), fill(2, 'TCS.NS', 'sell', 4, 3000, 20)]);
  assert.ok(Math.abs(closed[0].avg - 3004) < 1e-9);
  assert.ok(Math.abs(closed[0].pnl - (-16 - 20)) < 0.01);
  assert.ok(Math.abs(pos['TCS.NS'].cost - 6 * 3004) < 1e-9);
});

test('US fills and fills saved before charges existed cost nothing extra', () => {
  const { cash, closed } = replay([fill(1, 'NVDA', 'buy', 10, 100), fill(2, 'NVDA', 'sell', 10, 110), fill(3, 'TCS.NS', 'buy', 1, 3000)]);
  assert.equal(cash.USD, ACCOUNT.deposit.USD + 100);
  assert.equal(cash.INR, ACCOUNT.deposit.INR - 3000);
  assert.equal(closed[0].pnl, 100);
});
