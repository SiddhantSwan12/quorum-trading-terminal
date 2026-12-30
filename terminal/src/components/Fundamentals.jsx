// Screener-style fundamentals for one company: a ratio strip, machine-generated checks, and the
// statements as tables with periods across. Figures come from server/app.py (Yahoo Finance), in
// rupee crore for Indian companies and dollar millions for US ones.
import { useEffect, useState, useSyncExternalStore } from 'react';
import Tabs from './Tabs.jsx';
import { getFundamentals, getPeers } from '../lib/api.js';
import { openSymbol } from '../data/live.js';
import { BY_SYMBOL } from '../data/universe.js';
import { useTerminal, select } from '../data/store.js';
import { go } from '../lib/router.js';
import { big, bigUnit, pct, num, price, longDate, shortDate, int, tone } from '../lib/format.js';
import { getIncomeStatements } from '../lib/fundamentals-client.js';

const cache = new Map(); // symbol -> { data } | { error }
const inflight = new Map();
const listeners = new Set();
let version = 0;
const announce = () => { version++; for (const fn of listeners) fn(); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Fundamentals for a symbol, fetched once per session and shared by every panel that shows them. */
export function useFundamentals(symbol, enabled = true) {
  useSyncExternalStore(subscribe, () => version);
  useEffect(() => {
    if (!enabled || !symbol || cache.has(symbol) || inflight.has(symbol)) return;
    const p = getFundamentals(symbol)
      .then((data) => {
        cache.set(symbol, { data });
        if (data.nse?.status === 'loading') setTimeout(() => { cache.delete(symbol); announce(); }, 20_000);
      })
      .catch((e) => cache.set(symbol, { error: e.message }))
      .finally(() => { inflight.delete(symbol); announce(); });
    inflight.set(symbol, p);
  }, [symbol, enabled]);
  return cache.get(symbol) ?? { loading: enabled };
}

export function retryFundamentals(symbol) {
  cache.delete(symbol);
  announce();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const periodLabel = (p) => (p.length === 7 ? `${MONTHS[+p.slice(5, 7) - 1]} ${p.slice(0, 4)}` : `FY${p}`);

/** One statement as a table: rows of figures, periods across, newest on the right. */
function Statement({ rows, periods, ccy, caption }) {
  return (
    <div className="scroll">
      <table className="tbl stmt">
        <thead>
          <tr>
            <th>{caption}</th>
            {periods.map((p) => <th key={p} className="r">{periodLabel(p)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.strong ? 'strong' : ''}>
              <td>{r.label}</td>
              {periods.map((p, i) => {
                const v = r.values[i];
                let text;
                if (v == null || Number.isNaN(v)) text = <span className="muted">—</span>;
                else if (r.kind === 'pct') text = pct(v, { sign: false, digits: 1 });
                else if (r.kind === 'pctSigned') text = pct(v, { digits: 1 });
                else if (r.kind === 'perShare') text = price(v, ccy);
                else if (r.kind === 'days') text = `${num(v, 1)} d`;
                else if (r.kind === 'multiple') text = `${num(v, 2)}×`;
                else text = big(v, ccy);
                const cls = r.kind === 'pctSigned' ? tone(v) : r.signed && v < 0 ? 'neg' : '';
                return <td key={p} className={`num ${cls}`}>{text}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Change against the same period a year earlier, matched by period, so a missing quarter leaves a gap rather than a wrong figure. */
function yoy(rows, key) {
  const byPeriod = new Map(rows.map((r) => [r.period, r]));
  return rows.map((r) => {
    const year = +r.period.slice(0, 4) - 1;
    const p = byPeriod.get(`${year}${r.period.slice(4)}`);
    if (!p || p[key] == null || r[key] == null || p[key] <= 0) return null;
    return r[key] / p[key] - 1;
  });
}

function Sources({ rows }) {
  const srcs = [...new Set(rows.map((r) => r.source || 'Yahoo Finance'))];
  const latestFiling = [...rows].reverse().find((r) => r.sourceUrl);
  return <p className="notice" style={{ padding: '8px 16px 0' }}>Sources: {srcs.join(', ')}. {latestFiling && <a className="linkbtn" href={latestFiling.sourceUrl} target="_blank" rel="noreferrer">NSE filings ↗</a>}</p>;
}

function RatioHistory({ f }) {
  const data = f.ratioHistory ?? [];
  if (!data.length) return <div className="panel-body"><div className="empty">Ratio history appears after the server refreshes the stored statements.</div></div>;
  const definitions = [
    ['Return on equity', 'roe', 'pct'], ['Return on capital employed', 'roce', 'pct'],
    ['Debt / equity', 'debtToEquity', 'multiple'], ['Current ratio', 'currentRatio', 'multiple'],
    ['Quick ratio', 'quickRatio', 'multiple'], ['Interest coverage', 'interestCoverage', 'multiple'],
    ['Debtor days', 'debtorDays', 'days'], ['Inventory days', 'inventoryDays', 'days'],
    ['Payable days', 'payableDays', 'days'], ['Cash conversion cycle', 'cashConversionDays', 'days'],
    ['Working capital days', 'workingCapitalDays', 'days'], ['Operating cash / net profit', 'cashToProfit', 'multiple'],
    ['Free cash flow margin', 'fcfMargin', 'pct'],
  ];
  const rows = definitions.map(([label, key, kind]) => ({ label, kind, values: data.map((r) => r[key]) }));
  return <>
    <Statement rows={rows} periods={data.map((r) => r.period)} ccy={f.ccy} caption="Annual ratios" />
    <div className="panel-body notice" style={{ lineHeight: 1.7 }}>
      <p style={{ margin: '0 0 8px' }}>Returns use average opening and closing balances from consecutive fiscal years. Debtor days use annual sales; inventory and payable days use reported cost of revenue. Working capital days use closing current assets less current liabilities, divided by annual sales. All day measures use 365 days.</p>
      <p style={{ margin: 0 }}>A dash means a required figure or the preceding year's balance is unavailable, or the denominator is not positive. Inventory is not substituted for cost of revenue. Quick ratio is current assets less inventory, divided by current liabilities. Sources: {[...new Set(data.flatMap((r) => r.sources ?? []))].join(', ')}.</p>
    </div>
  </>;
}

function useIncomeBasis(symbol, basis) {
  const [result, setResult] = useState({});
  useEffect(() => {
    if (basis === 'reported') { setResult({}); return; }
    const controller = new AbortController();
    setResult({ loading: true, symbol, basis });
    getIncomeStatements(symbol, basis, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ data, symbol, basis }); })
      .catch((error) => { if (!controller.signal.aborted) setResult({ error: error.message, symbol, basis }); });
    return () => controller.abort();
  }, [symbol, basis]);
  return result.symbol === symbol && result.basis === basis ? result : { loading: basis !== 'reported' };
}

function Quarters({ f, all }) {
  const q = all ? f.quarters : f.quarters.slice(-13);
  const periods = q.map((x) => x.period);
  const col = (k) => q.map((x) => x[k]);
  const rows = [
    { label: 'Sales', values: col('sales'), strong: true },
    { label: 'Sales growth, YoY', values: yoy(q, 'sales'), kind: 'pctSigned' },
    { label: 'Expenses', values: col('expenses') },
    { label: 'Operating profit', values: col('opProfit'), signed: true },
    { label: 'OPM', values: col('opm'), kind: 'pct' },
    { label: 'Other income', values: col('otherIncome'), signed: true },
    { label: 'Interest', values: col('interest') },
    { label: 'Depreciation', values: col('depreciation') },
    { label: 'Profit before tax', values: col('pbt'), signed: true },
    { label: 'Tax', values: col('tax'), signed: true },
    { label: 'Net profit', values: col('netProfit'), strong: true, signed: true },
    { label: 'Net profit growth, YoY', values: yoy(q, 'netProfit'), kind: 'pctSigned' },
    { label: 'EPS', values: col('eps'), kind: 'perShare', signed: true },
  ];
  return <><Statement rows={rows} periods={periods} ccy={f.ccy} caption={`Quarter, ${f.ccy === 'INR' ? '₹ crore' : '$ million'}`} /><Sources rows={q} /></>;
}

function Annual({ f, all }) {
  const a = all ? f.annual : f.annual.slice(-10);
  const periods = a.map((x) => x.period);
  const col = (k) => a.map((x) => x[k]);
  const payout = a.map((x) => (x.netProfit > 0 && x.dividendsPaid != null ? Math.abs(x.dividendsPaid) / x.netProfit : null));
  const rows = [
    { label: 'Sales', values: col('sales'), strong: true },
    { label: 'Sales growth', values: yoy(a, 'sales'), kind: 'pctSigned' },
    { label: 'Expenses', values: col('expenses') },
    { label: 'Operating profit', values: col('opProfit'), signed: true },
    { label: 'OPM', values: col('opm'), kind: 'pct' },
    { label: 'Other income', values: col('otherIncome'), signed: true },
    { label: 'Interest', values: col('interest') },
    { label: 'Depreciation', values: col('depreciation') },
    { label: 'Profit before tax', values: col('pbt'), signed: true },
    { label: 'Tax', values: col('tax'), signed: true },
    { label: 'Net profit', values: col('netProfit'), strong: true, signed: true },
    { label: 'Net profit growth', values: yoy(a, 'netProfit'), kind: 'pctSigned' },
    { label: 'EPS', values: col('eps'), kind: 'perShare', signed: true },
    { label: 'Dividend payout', values: payout, kind: 'pct' },
  ];
  return <><Statement rows={rows} periods={periods} ccy={f.ccy} caption={`Year to ${f.fiscalYearEnd ?? 'year end'}, ${f.ccy === 'INR' ? '₹ crore' : '$ million'}`} /><Sources rows={a} /></>;
}

function Balance({ f }) {
  const b = f.balance;
  const periods = b.map((x) => x.period);
  const col = (k) => b.map((x) => x[k]);
  const rows = [
    { label: 'Equity capital', values: col('shareCapital') },
    { label: 'Reserves', values: col('reserves'), signed: true },
    { label: 'Shareholders’ funds', values: col('equity'), strong: true },
    { label: 'Borrowings', values: col('debt') },
    { label: 'Current liabilities', values: col('currentLiab') },
    { label: 'Total liabilities', values: col('totalLiab') },
    { label: 'Fixed assets', values: col('fixedAssets') },
    { label: 'Investments', values: col('investments') },
    { label: 'Receivables', values: col('receivables') },
    { label: 'Inventory', values: col('inventory') },
    { label: 'Cash and equivalents', values: col('cash') },
    { label: 'Current assets', values: col('currentAssets') },
    { label: 'Total assets', values: col('totalAssets'), strong: true },
  ];
  return <Statement rows={rows} periods={periods} ccy={f.ccy} caption={`At year end, ${f.ccy === 'INR' ? '₹ crore' : '$ million'}`} />;
}

function CashFlow({ f }) {
  const c = f.cashflow;
  const periods = c.map((x) => x.period);
  const col = (k) => c.map((x) => x[k]);
  const rows = [
    { label: 'From operations', values: col('cfo'), strong: true, signed: true },
    { label: 'From investing', values: col('cfi'), signed: true },
    { label: 'From financing', values: col('cff'), signed: true },
    { label: 'Capital expenditure', values: col('capex'), signed: true },
    { label: 'Free cash flow', values: col('fcf'), strong: true, signed: true },
    { label: 'Dividends paid', values: col('dividendsPaid'), signed: true },
    { label: 'Net change in cash', values: col('netChange'), signed: true },
  ];
  return <Statement rows={rows} periods={periods} ccy={f.ccy} caption={`Year, ${f.ccy === 'INR' ? '₹ crore' : '$ million'}`} />;
}

function HoldingHistory({ h }) {
  const rows = [...(h.history ?? [])].reverse();
  if (!rows.length) return null;
  return (
    <div className="scroll">
      <table className="tbl stmt">
        <thead><tr><th>Quarter, NSE filing</th><th className="r">Promoters</th><th className="r">Public</th><th className="r">Promoter change</th></tr></thead>
        <tbody>
          {rows.map((r, i) => {
            const prev = rows[i + 1];
            const d = prev ? r.promoters - prev.promoters : null;
            return (
              <tr key={r.period}>
                <td>{periodLabel(r.period)}</td>
                <td className="num">{pct(r.promoters, { sign: false, digits: 2 })}</td>
                <td className="num">{pct(r.public, { sign: false, digits: 2 })}</td>
                <td className={`num ${d == null ? 'muted' : d > 0.0005 ? 'pos' : d < -0.0005 ? 'neg' : 'muted'}`}>{d == null ? '—' : `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(2)} pts`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Holding({ f }) {
  const h = f.holding;
  const rows = [
    { name: f.market === 'IN' ? 'Promoters' : 'Insiders', v: h.promoters },
    { name: 'Institutions', v: h.institutions },
    { name: h.holdingSource ? 'Public, including institutions' : 'Public and others', v: h.public },
  ].filter((r) => r.v != null);
  if (!rows.length) return <div className="panel-body"><div className="empty">Yahoo Finance has no holding data for this company.</div></div>;
  const max = Math.max(...rows.map((r) => r.v));
  return (
    <div className="panel-body">
      {rows.map((r, i) => (
        <div key={r.name} className="barlist-row">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: i === 0 ? 'var(--text)' : 'var(--muted)' }}>{r.name}</span>
            <span className="num">{pct(r.v, { sign: false, digits: 2 })}</span>
          </div>
          <div style={{ height: 2, marginTop: 6, background: 'var(--raised)' }}>
            <div style={{ height: 2, width: `${(r.v / max) * 88}%`, background: i === 0 ? 'var(--accent)' : 'var(--muted)' }} />
          </div>
        </div>
      ))}
      <p className="notice" style={{ margin: '8px 0 0' }}>
        {h.institutionsCount != null ? `${int(h.institutionsCount)} institutions hold it. ` : ''}
        {h.holdingSource ? `Promoter and public from NSE’s shareholding filing for ${periodLabel(h.asOf)}; institutions from Yahoo Finance. The FII / DII split is only in the XBRL filing and is not read.` : f.market === 'IN' ? 'From Yahoo Finance; NSE’s quarterly shareholding filings load in the background on first open.' : 'Latest filing as reported to Yahoo Finance.'}
      </p>
      <HoldingHistory h={h} />
    </div>
  );
}

function PeerRow({ r, ccy, self, onOpen }) {
  const cell = (v, fmt) => (v == null ? <span className="muted">—</span> : fmt(v));
  return (
    <tr className={self ? '' : 'link'} aria-selected={self} onClick={() => !self && onOpen(r.symbol)}>
      <td>
        <span className="sym">{r.code}</span><span className="xch">{r.exchange}</span>
        <div className="subline" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
      </td>
      <td className="num">{cell(r.price, (v) => price(v, ccy))}</td>
      <td className="num">{cell(r.pe, (v) => num(v, 1))}</td>
      <td className="num">{cell(r.mcap, (v) => big(v, ccy, 0))}</td>
      <td className="num">{cell(r.divYield, (v) => pct(v, { sign: false }))}</td>
      <td className={`num ${tone(r.profitQtrYoY)}`}>{cell(r.profitQtrYoY, (v) => pct(v, { digits: 1 }))}</td>
      <td className={`num ${tone(r.salesQtrYoY)}`}>{cell(r.salesQtrYoY, (v) => pct(v, { digits: 1 }))}</td>
      <td className="num">{cell(r.roce, (v) => pct(v, { sign: false, digits: 1 }))}</td>
    </tr>
  );
}

/** Peers from the server's universe (Nifty 500 and S&P 500) in the same industry, largest first. */
function Peers({ symbol, f }) {
  const me = BY_SYMBOL[symbol];
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let on = true;
    setRes(null); setErr(null);
    getPeers(symbol).then((r) => on && setRes(r)).catch((e) => on && setErr(e.message));
    return () => { on = false; };
  }, [symbol]);
  const ccy = me.ccy;
  const self = { symbol, code: me.code ?? symbol, name: me.name, exchange: me.exchange, price: f.ratios.price, pe: f.ratios.pe, mcap: f.ratios.marketCap, divYield: f.ratios.divYield, profitQtrYoY: f.growth.profitQtrYoY, salesQtrYoY: f.growth.salesQtrYoY, roce: f.ratios.roce };
  const open = (sym) => openSymbol(sym).then(() => { select(sym); go(`/symbol/${sym}`); }).catch(() => {});
  return (
    <>
      <div className="scroll">
        <table className="tbl stmt">
          <thead>
            <tr>
              <th>{res?.industry || me.industry || me.sector || 'Peers'}</th>
              <th className="r">Price</th>
              <th className="r">P/E</th>
              <th className="r">Mkt cap, {ccy === 'INR' ? '₹ Cr' : '$ M'}</th>
              <th className="r">Div yield</th>
              <th className="r">Profit, qtr YoY</th>
              <th className="r">Sales, qtr YoY</th>
              <th className="r">ROCE</th>
            </tr>
          </thead>
          <tbody>
            <PeerRow r={self} ccy={ccy} self onOpen={open} />
            {(res?.rows ?? []).map((r) => <PeerRow key={r.symbol} r={r} ccy={ccy} onOpen={open} />)}
          </tbody>
        </table>
      </div>
      {!res && !err && <div className="panel-body"><div className="skel" style={{ height: 12, width: '50%' }} /></div>}
      {err && <div className="panel-body"><span className="error">{err}</span></div>}
      {res && !res.rows.length && (
        <div className="panel-body"><div className="empty">{res.industry ? `No other ${res.industry} company in the Nifty 500 or S&P 500.` : 'Yahoo gives no industry for this company, so there is nothing to match peers on.'}</div></div>
      )}
      {res && res.rows.some((r) => r.loaded === false) && <p className="notice" style={{ padding: '0 16px 12px' }}>Some peers are still loading their fundamentals; figures fill in as the background refresh reaches them.</p>}
    </>
  );
}

function Skeleton() {
  return (
    <div className="panel-body" aria-busy="true" aria-label="Loading fundamentals">
      <div className="fund-kpis">
        {Array.from({ length: 8 }, (_, i) => (
          <div className="kpi" key={i}><div className="label">&nbsp;</div><div className="skel" style={{ width: 72, height: 22 }} /></div>
        ))}
      </div>
      <div className="skel" style={{ height: 14, width: '60%', marginTop: 20 }} />
      {Array.from({ length: 6 }, (_, i) => <div className="skel" key={i} style={{ height: 12, marginTop: 14 }} />)}
    </div>
  );
}

export default function Fundamentals({ symbol }) {
  const st = useTerminal();
  const [tab, setTab] = useState('quarters');
  const [all, setAll] = useState(false);
  const [basis, setBasis] = useState('reported');
  useEffect(() => { setBasis('reported'); }, [symbol]);
  const incomeBasis = useIncomeBasis(symbol, basis);
  const live = st.server.checked && st.server.feed; // statements come from the server's store even when the bars feed is down
  const r = useFundamentals(symbol, live);
  const u = BY_SYMBOL[symbol];
  const f = r.data;
  const income = basis === 'reported' ? f : incomeBasis.data && f ? { ...f, quarters: incomeBasis.data.quarters, annual: incomeBasis.data.annual } : null;

  return (
    <section className="panel" aria-labelledby="fd-h">
      <div className="panel-head">
        <h2 id="fd-h">Fundamentals</h2>
        <span className="notice">
          {f ? `Consolidated where reported, ${f.ccy === 'INR' ? '₹ crore' : '$ million'}${f.fiscalYearEnd ? `, year ends ${f.fiscalYearEnd}` : ''}. ${f.quarters.length} quarters stored. ${f.nse?.status === 'loading' ? 'NSE filings loading in the background…' : f.nse?.status === 'done' ? 'Yahoo Finance and NSE filings' : 'Yahoo Finance'}, ${longDate(f.asOf)}.` : live ? 'Yahoo Finance' : 'Needs the server'}
        </span>
      </div>

      {!st.server.checked && <Skeleton />}
      {st.server.checked && !st.server.feed && (
        <div className="panel-body"><div className="empty">Start server/app.py to load statements, ratios and shareholding from Yahoo Finance.</div></div>
      )}
      {live && r.loading && <Skeleton />}
      {live && r.error && (
        <div className="panel-body">
          <span className="error">Couldn’t load fundamentals: {r.error}</span>{' '}
          <button className="linkbtn" onClick={() => retryFundamentals(symbol)}>Retry</button>
        </div>
      )}

      {f && (
        <>
          <div className="panel-body" style={{ paddingBottom: 16 }}>
            <div className="fund-kpis" aria-label="Key ratios">
              <Kpi label="Market cap" value={big(f.ratios.marketCap, f.ccy, 0)} sfx={f.ccy === 'INR' ? 'Cr' : 'M'} />
              <Kpi label="Stock P/E" value={f.ratios.pe == null ? '—' : num(f.ratios.pe, 1)} />
              <Kpi label="Book value" value={f.ratios.bookValue == null ? '—' : price(f.ratios.bookValue, f.ccy)} />
              <Kpi label="Price to book" value={f.ratios.pb == null ? '—' : num(f.ratios.pb, 2)} />
              <Kpi label="Dividend yield" value={pct(f.ratios.divYield, { sign: false })} />
              <Kpi label="ROCE" value={pct(f.ratios.roce, { sign: false, digits: 1 })} />
              <Kpi label="ROE" value={pct(f.ratios.roe, { sign: false, digits: 1 })} />
              <Kpi label="Debt to equity" value={f.ratios.debtToEquity == null ? '—' : num(f.ratios.debtToEquity, 2)} />
              <Kpi label="EV / EBITDA" value={f.ratios.evEbitda == null ? '—' : num(f.ratios.evEbitda, 1)} />
              <Kpi label="EPS, trailing" value={f.ratios.eps == null ? '—' : price(f.ratios.eps, f.ccy)} />
            </div>
          </div>

          <div className="fund-grid">
            <div style={{ minWidth: 0 }}>
              <div className="panel-head" style={{ borderTop: '1px solid var(--rule)' }}>
                <Tabs
                  label="Statements"
                  value={tab}
                  onChange={setTab}
                  items={[
                    { id: 'quarters', label: 'Quarters' },
                    { id: 'annual', label: 'Profit & loss' },
                    { id: 'balance', label: 'Balance sheet' },
                    { id: 'cash', label: 'Cash flow' },
                    { id: 'ratios', label: 'Ratios' },
                    { id: 'holding', label: 'Shareholding' },
                    { id: 'peers', label: 'Peers' },
                  ]}
                />
                {income && (tab === 'quarters' || tab === 'annual') && (tab === 'quarters' ? income.quarters.length > 13 : income.annual.length > 10) && (
                  <button className="linkbtn" onClick={() => setAll((v) => !v)}>{all ? `Last ${tab === 'quarters' ? 13 : 10}` : `All ${tab === 'quarters' ? income.quarters.length : income.annual.length}`}</button>
                )}
              </div>
              {(tab === 'quarters' || tab === 'annual') && f.market === 'IN' && <div className="panel-body" style={{ paddingBottom: 8, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                <label htmlFor={`income-basis-${symbol}`} className="notice">P&amp;L basis</label>
                <select className="select" id={`income-basis-${symbol}`} value={basis} onChange={(e) => setBasis(e.target.value)} style={{ width: 'auto', maxWidth: '100%' }}>
                  <option value="reported">Reported history</option><option value="consolidated">NSE consolidated</option><option value="standalone">NSE standalone</option>
                </select>
                <span className="notice">Applies to profit &amp; loss only.</span>
              </div>}
              {(tab === 'quarters' || tab === 'annual') && basis !== 'reported' && (incomeBasis.loading ? <div className="panel-body notice" role="status">Loading {basis} NSE filings. The first request may take a few minutes.</div> : incomeBasis.error ? <div className="panel-body error" role="alert">{incomeBasis.error}</div> : <div className="panel-body notice" style={{ paddingBottom: 8 }}>NSE {basis} filings only. No figures from the other reporting basis are substituted.</div>)}
              {tab === 'quarters' && income && (income.quarters.length ? <Quarters f={income} all={all} /> : <Empty what="quarterly results on this basis" />)}
              {tab === 'annual' && income && (income.annual.length ? <Annual f={income} all={all} /> : <Empty what="an annual profit and loss on this basis" />)}
              {tab === 'balance' && (f.balance.length ? <Balance f={f} /> : <Empty what="a balance sheet" />)}
              {tab === 'cash' && (f.cashflow.length ? <CashFlow f={f} /> : <Empty what="a cash-flow statement" />)}
              {tab === 'ratios' && <RatioHistory f={f} />}
              {tab === 'holding' && <Holding f={f} />}
              {tab === 'peers' && <Peers symbol={symbol} f={f} />}
            </div>

            <aside className="fund-side">
              <h3>Checks</h3>
              {f.checks.length ? (
                <ul className="checks">
                  {f.checks.map((c, i) => <li key={i} className={c.ok === true ? 'ok' : c.ok === false ? 'bad' : ''}>{c.text}</li>)}
                </ul>
              ) : <p className="notice">Nothing stands out on the statements.</p>}
              <p className="notice">Machine-generated from the statements above. Not a recommendation.</p>

              <h3>Growth</h3>
              <div className="kv num">
                <span className="k">Sales, 3-year CAGR</span><span className={`v ${tone(f.growth.sales3y)}`}>{pct(f.growth.sales3y, { digits: 1 })}</span>
                <span className="k">Profit, 3-year CAGR</span><span className={`v ${tone(f.growth.profit3y)}`}>{pct(f.growth.profit3y, { digits: 1 })}</span>
                <span className="k">Sales, last quarter YoY</span><span className={`v ${tone(f.growth.salesQtrYoY)}`}>{pct(f.growth.salesQtrYoY, { digits: 1 })}</span>
                <span className="k">Profit, last quarter YoY</span><span className={`v ${tone(f.growth.profitQtrYoY)}`}>{pct(f.growth.profitQtrYoY, { digits: 1 })}</span>
              </div>

              <h3>Dates</h3>
              <div className="kv num">
                <span className="k">Next results</span><span className="v">{f.calendar.earningsDate ? shortDate(f.calendar.earningsDate.slice(0, 10)) : <span className="muted">—</span>}</span>
                <span className="k">Last ex-dividend</span><span className="v">{f.calendar.exDividendDate ? shortDate(f.calendar.exDividendDate.slice(0, 10)) : <span className="muted">—</span>}</span>
                <span className="k">52-week range</span><span className="v">{price(f.ratios.low52, f.ccy)} – {price(f.ratios.high52, f.ccy)}</span>
              </div>
              {u?.summary && <p className="about">{u.summary}</p>}
            </aside>
          </div>
        </>
      )}
    </section>
  );
}

const Kpi = ({ label, value, sfx }) => (
  <div className="kpi"><div className="label">{label}</div><div className="value num">{value}{sfx && <span className="sfx">{sfx}</span>}</div></div>
);
const Empty = ({ what }) => <div className="panel-body"><div className="empty">Yahoo Finance has no {what} for this company.</div></div>;
