// Indian equity delivery charges, per order. Rates as used by Market Lab (MIT, lab/swing.py, December 2026):
// statutory rates change, so check them against NSE's circulars and your broker's contract note.
export const IN_DELIVERY = {
  stt: 0.001, // securities transaction tax, each side
  stamp: 0.00015, // stamp duty, buys only
  exchange: 0.0000297, // NSE transaction charge, each side
  sebi: 0.000001, // SEBI turnover fee (Rs 10 a crore), each side
  gst: 0.18, // on brokerage, exchange, SEBI and DP charges
  dp: 15.93, // depository charge per sale, rupees; broker-specific
};

/** Every charge on one delivery order of `value` rupees, itemised. Brokerage is rupees per order (most brokers charge 0 for delivery). */
export function indiaDeliveryCharges(side, value, { brokerage = 0, dp = IN_DELIVERY.dp } = {}) {
  const r = IN_DELIVERY;
  const stt = value * r.stt;
  const stamp = side === 'buy' ? value * r.stamp : 0;
  const exchange = value * r.exchange;
  const sebi = value * r.sebi;
  const depository = side === 'sell' ? dp : 0;
  const gst = r.gst * (brokerage + exchange + sebi + depository);
  return { brokerage, stt, stamp, exchange, sebi, dp: depository, gst, total: brokerage + stt + stamp + exchange + sebi + depository + gst };
}
