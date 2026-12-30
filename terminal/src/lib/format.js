// Every figure on screen goes through these. Signs live in the text; colour, where it is used,
// only repeats what the sign already says.
const MINUS = '−';

const cache = {};
function fmt(locale, d) {
  const k = `${locale}:${d}`;
  return (cache[k] ??= new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
}
// Rupees group in lakh and crore: ₹12,34,567.89. Dollars in thousands.
const LOCALE = { USD: 'en-US', INR: 'en-IN' };
const SYMBOL = { USD: '$', INR: '₹' };

function signOf(v) {
  if (v > 0) return '+';
  if (v < 0) return MINUS;
  return '';
}

/** 1234.5 -> "1,234.50" (prices and plain figures keep US grouping) */
export function num(v, digits = 2) {
  if (v == null || Number.isNaN(v)) return '—';
  const s = fmt('en-US', digits).format(Math.abs(v));
  return v < 0 ? MINUS + s : s;
}

/** A price in its own currency's grouping, no symbol: 1412.5 INR -> "1,412.50" */
export function price(v, ccy = 'USD', digits = 2) {
  if (v == null || Number.isNaN(v)) return '—';
  const s = fmt(LOCALE[ccy] ?? 'en-US', digits).format(Math.abs(v));
  return v < 0 ? MINUS + s : s;
}

/** A change: always signed. 0 prints as "0.00". */
export function chg(v, digits = 2) {
  if (v == null || Number.isNaN(v)) return '—';
  const r = Number(v.toFixed(digits));
  return signOf(r) + fmt('en-US', digits).format(Math.abs(r));
}

/** Money: "$1,234.50", "₹12,34,567.00"; signed: "+$1,234.50" / "−$1,234.50" */
export function money(v, { sign = false, digits = 2, ccy = 'USD' } = {}) {
  if (v == null || Number.isNaN(v)) return '—';
  const r = Number(v.toFixed(digits));
  const body = (SYMBOL[ccy] ?? ccy + ' ') + fmt(LOCALE[ccy] ?? 'en-US', digits).format(Math.abs(r));
  if (sign) return signOf(r) + body;
  return r < 0 ? MINUS + body : body;
}

/** Percent from a ratio: 0.0123 -> "+1.23%" */
export function pct(ratio, { sign = true, digits = 2 } = {}) {
  if (ratio == null || Number.isNaN(ratio) || !Number.isFinite(ratio)) return '—';
  const r = Number((ratio * 100).toFixed(digits));
  return (sign ? signOf(r) : r < 0 ? MINUS : '') + fmt('en-US', digits).format(Math.abs(r)) + '%';
}

export function int(v, ccy = 'USD') {
  if (v == null || Number.isNaN(v)) return '—';
  return (v < 0 ? MINUS : '') + fmt(LOCALE[ccy] ?? 'en-US', 0).format(Math.abs(Math.round(v)));
}

/** Volume in a narrow column: 182,431,220 -> "182.4M" */
export function vol(v) {
  if (v == null) return '—';
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return String(Math.round(v));
}

/** Statement figures: rupees in crore, dollars in millions. 4032883097 INR -> "403.3" (Cr) */
export const bigUnit = (ccy) => (ccy === 'INR' ? 'crore' : 'million');
export function big(v, ccy = 'USD', digits) {
  if (v == null || Number.isNaN(v)) return '—';
  const d = ccy === 'INR' ? 1e7 : 1e6;
  const x = v / d;
  const dd = digits ?? (Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 100 ? 1 : 2);
  return (x < 0 ? MINUS : '') + fmt(LOCALE[ccy] ?? 'en-US', dd).format(Math.abs(x));
}

/** Polarity class for a signed figure: colour only repeats the sign. */
export const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function dayParts(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { y, m, d, dow: dt.getUTCDay() };
}
export function longDate(isoDate) {
  const { y, m, d, dow } = dayParts(isoDate);
  return `${DAYS[dow]} ${d} ${MONTHS[m - 1]} ${y}`;
}
export function shortDate(isoDate) {
  const { m, d } = dayParts(isoDate);
  return `${d} ${MONTHS[m - 1]}`;
}
export function dowDate(isoDate) {
  const { d, dow } = dayParts(isoDate);
  return `${DAYS[dow]} ${d}`;
}
export function monthLabel(isoDate) {
  const { y, m } = dayParts(isoDate);
  return m === 1 ? String(y) : MONTHS[m - 1];
}

/** minutes after midnight -> "14:35" */
export function hhmm(min) {
  const h = Math.floor(min / 60);
  const m = Math.floor(min % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
export function hhmmss(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export { MINUS };
