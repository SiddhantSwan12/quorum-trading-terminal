// The screener: every company in the Nifty 500 and the S&P 500, filtered from a bar of chips the way
// the big platforms do it, with a column set per question. Filters and the market are the state of
// a screen; a screen can be saved.
import { useEffect, useRef, useState } from 'react';
import Tabs from '../components/Tabs.jsx';
import { Chip, useMenuClose } from '../components/Menu.jsx';
import { useTerminal, select } from '../data/store.js';
import { MARKETS, WATCHLIST } from '../data/universe.js';
import { openSymbol } from '../data/live.js';
import { screenCompanies, universeStatus, describeScreen } from '../lib/api.js';
import { go } from '../lib/router.js';
import { price, pct, num, big, int, tone, shortDate, vol } from '../lib/format.js';

const KEY = 'quorum-screens-v2';

// Every field a chip can bound or a column can show. Bounds are typed in the unit shown; scale
// turns them into the fraction or raw value the server keeps. unit and scale may depend on the market.
const F = (label, o = {}) => ({ label, ...o });
const PCT = { unit: '%', scale: 0.01, fmt: (v) => pct(v, { digits: 1 }), tone: true };
const PCT0 = { unit: '%', scale: 0.01, fmt: (v) => pct(v, { sign: false, digits: 1 }) };
const X1 = { unit: '×', fmt: (v) => num(v, 1) };
const MONEY = { unit: (m) => (m === 'IN' ? '₹' : '$'), fmt: (v, m) => price(v, MARKETS[m].ccy) };
const BIG = { unit: (m) => (m === 'IN' ? '₹ Cr' : '$ M'), scale: (m) => (m === 'IN' ? 1e7 : 1e6), fmt: (v, m) => big(v, MARKETS[m].ccy, 0) };
const VOL = { fmt: (v) => vol(v) };
const FIELDS = {
  price: F('Price', MONEY),
  chgPct: F('Chg %', PCT),
  mcap: F('Mkt cap', { unit: (m) => (m === 'IN' ? '₹ Cr' : '$ M'), scale: (m) => (m === 'IN' ? 1e7 : 1e6), fmt: (v, m) => big(v, MARKETS[m].ccy, 0) }),
  pe: F('P/E', X1),
  pb: F('P/B', X1),
  peg: F('PEG', { fmt: (v) => num(v, 2) }),
  evEbitda: F('EV/EBITDA', X1),
  divYield: F('Div yield', PCT0),
  payout: F('Payout', PCT0),
  roce: F('ROCE', PCT0),
  roe: F('ROE', PCT0),
  opm: F('Op margin', PCT0),
  npm: F('Net margin', PCT0),
  de: F('D/E', { unit: '×', fmt: (v) => num(v, 2) }),
  sales3y: F('Sales 3y', PCT),
  profit3y: F('Profit 3y', PCT),
  sales1y: F('Sales 1y', PCT),
  profit1y: F('Profit 1y', PCT),
  salesQtrYoY: F('Qtr sales YoY', PCT),
  profitQtrYoY: F('Qtr profit YoY', PCT),
  revYoY: F('Revenue YoY', PCT),
  epsQtrYoY: F('EPS qtr YoY', PCT),
  chg52w: F('52w change', PCT),
  pos52: F('In 52w range', PCT0),
  beta: F('Beta', { fmt: (v) => num(v, 2) }),
  analystMean: F('Analyst score', { fmt: (v) => num(v, 1), hint: '1 is strong buy, 5 is sell' }),
  target: F('Target', MONEY),
  upside: F('Upside to target', PCT),
  promoters: F('Promoters', PCT0),
  institutions: F('Institutions', PCT0),
  checksBad: F('Checks failing', { fmt: (v) => int(v) }),
  vs50: F('vs 50-day avg', PCT),
  vs200: F('vs 200-day avg', PCT),
  from52wHigh: F('From 52w high', PCT),
  from52wLow: F('From 52w low', PCT),
  relVol: F('Rel volume', { fmt: (v) => `${num(v, 2)}×` }),
  vol: F('Volume', VOL),
  avgVol: F('Avg volume', VOL),
  pre: F('Pre-market', MONEY),
  preChg: F('Pre-mkt chg', PCT),
  post: F('Post-market', MONEY),
  postChg: F('Post-mkt chg', PCT),
  targetLow: F('Target low', MONEY),
  targetHigh: F('Target high', MONEY),
  analysts: F('Analysts', { fmt: (v) => int(v) }),
  dps: F('Dividend per share', MONEY),
  divYield5y: F('5y avg yield', PCT0),
  salesTTM: F('Sales TTM', BIG),
  profitTTM: F('Net profit TTM', BIG),
  ebitda: F('EBITDA', BIG),
  equity: F('Equity', BIG),
  debt: F('Debt', BIG),
  cash: F('Cash', BIG),
  totalAssets: F('Total assets', BIG),
  cfo: F('Operating cash flow', BIG),
  capex: F('Capex', BIG),
  fcf: F('Free cash flow', BIG),
  eps: F('EPS', MONEY),
  bookValue: F('Book value per share', MONEY),
  fcfps: F('FCF per share', MONEY),
};
const unitOf = (f, m) => (typeof f.unit === 'function' ? f.unit(m) : f.unit ?? '');
const scaleOf = (f, m) => (typeof f.scale === 'function' ? f.scale(m) : f.scale ?? 1);

const DEFAULT_CHIPS = ['price', 'chgPct', 'mcap', 'pe', 'divYield', 'roce', 'roe', 'de', 'profit3y', 'profitQtrYoY', 'chg52w', 'peg', 'beta'];
const ANALYST = [['strong_buy', 'Strong buy'], ['buy', 'Buy'], ['hold', 'Hold'], ['underperform', 'Underperform'], ['sell', 'Sell']];
const WITHIN = [[7, '7 days'], [14, '14 days'], [30, '30 days']];
const VIEWS = {
  overview: { label: 'Overview', cols: ['price', 'chgPct', 'mcap', 'pe', 'divYield', 'roce', 'profit3y', 'profitQtrYoY'] },
  performance: { label: 'Performance', cols: ['price', 'chgPct', 'chg52w', 'pos52', 'beta', 'mcap'] },
  valuation: { label: 'Valuation', cols: ['price', 'mcap', 'pe', 'pb', 'peg', 'evEbitda', 'divYield', 'payout'] },
  profitability: { label: 'Profitability', cols: ['roce', 'roe', 'opm', 'npm', 'sales3y', 'profit3y', 'salesQtrYoY', 'profitQtrYoY', 'de'] },
  technicals: { label: 'Technicals', cols: ['price', 'chgPct', 'vs50', 'vs200', 'from52wHigh', 'from52wLow', 'relVol', 'beta'] },
  extended: { label: 'Extended hours', cols: ['price', 'chgPct', 'pre', 'preChg', 'post', 'postChg', 'vol', 'avgVol'] },
  forecasts: { label: 'Forecasts', cols: ['analyst', 'analysts', 'analystMean', 'targetLow', 'target', 'targetHigh', 'upside', 'earningsDate'] },
  dividends: { label: 'Dividends', cols: ['divYield', 'divYield5y', 'dps', 'payout', 'exDividendDate', 'eps'] },
  income: { label: 'Income statement', cols: ['salesTTM', 'profitTTM', 'ebitda', 'opm', 'npm', 'sales1y', 'profit1y', 'revYoY'] },
  balance: { label: 'Balance sheet', cols: ['equity', 'debt', 'cash', 'totalAssets', 'de', 'bookValue'] },
  cashflow: { label: 'Cash flow', cols: ['cfo', 'capex', 'fcf', 'fcfps', 'payout'] },
  pershare: { label: 'Per share', cols: ['eps', 'bookValue', 'fcfps', 'dps', 'price', 'pe', 'pb'] },
  analysts: { label: 'Agents', cols: ['agents', 'analyst', 'analystMean', 'target', 'upside', 'earningsDate', 'checksBad'] },
};
// Starting points. Numbers are in the units the chips show.
const PRESETS = [
  { name: 'Quality growth', bounds: { roce: { min: 15 }, profit3y: { min: 15 }, de: { max: 0.5 } } },
  { name: 'Cheap and paying', bounds: { pe: { max: 15 }, divYield: { min: 2 } } },
  { name: 'Results momentum', bounds: { salesQtrYoY: { min: 20 }, profitQtrYoY: { min: 20 } } },
  { name: 'Debt-free compounders', bounds: { de: { max: 0.05 }, roce: { min: 20 }, sales3y: { min: 10 } } },
  { name: 'Near the 52-week low', bounds: { pos52: { max: 20 }, roce: { min: 12 } } },
];

function loadSaved() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
const fmtBound = (v) => (v === '' || v == null ? null : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));

export default function Screener() {
  const st = useTerminal();
  const [market, setMarket] = useState(st.watchMarket ?? 'IN');
  const [bounds, setBounds] = useState({}); // field -> { min, max } in the chip's units
  const [sector, setSector] = useState('');
  const [analyst, setAnalyst] = useState([]);
  const [within, setWithin] = useState(null);
  const [watchOnly, setWatchOnly] = useState(false);
  const [q, setQ] = useState('');
  const [chips, setChips] = useState(DEFAULT_CHIPS);
  const [openChip, setOpenChip] = useState(null);
  const [view, setView] = useState('overview');
  const [sort, setSort] = useState({ id: 'mcap', dir: 'desc' });
  const [res, setRes] = useState(null);
  const [status, setStatus] = useState(null);
  const [err, setErr] = useState(null);
  const [saved, setSaved] = useState(loadSaved);
  const [active, setActive] = useState(null); // name of the preset or saved screen in use
  const [opening, setOpening] = useState(null);
  const [extra, setExtra] = useState({}); // view -> columns the trader added
  const [tick, setTick] = useState(0); // a manual refresh
  const [describeText, setDescribeText] = useState('');
  const [describing, setDescribing] = useState(null); // 'busy' | { note, model } | { error }
  const panelRef = useRef(null);
  const live = st.server.checked && st.server.feed; // the server with yfinance, whether or not the bars feed is up
  const timer = useRef(null);

  // The universe's load progress, polled while the background refresh runs.
  useEffect(() => {
    if (!live) return;
    let on = true;
    const tick = async () => {
      try { const s = await universeStatus(); if (on) setStatus(s); } catch { /* server gone */ }
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => { on = false; clearInterval(id); };
  }, [live]);

  useMenuClose(!!openChip, () => setOpenChip(null));

  const watchSymbols = [...WATCHLIST[market], ...(st.watch?.[market] ?? [])];

  // Run the screen whenever its inputs change, a beat after typing stops.
  useEffect(() => {
    if (!live) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const params = { market, sort: sort.id, dir: sort.dir };
      if (sector) params.sector = sector;
      if (q.trim()) params.q = q.trim();
      if (analyst.length) params.analyst = analyst.join(',');
      if (within) params.earningsWithin = within;
      if (watchOnly) params.symbols = watchSymbols.join(',');
      for (const [id, b] of Object.entries(bounds)) {
        const f = FIELDS[id];
        if (!f) continue;
        const k = scaleOf(f, market);
        if (b.min !== '' && b.min != null && !Number.isNaN(Number(b.min))) params[`min_${id}`] = Number(b.min) * k;
        if (b.max !== '' && b.max != null && !Number.isNaN(Number(b.max))) params[`max_${id}`] = Number(b.max) * k;
      }
      try { setRes(await screenCompanies(params)); setErr(null); } catch (e) { setErr(e.message); }
    }, 250);
    return () => clearTimeout(timer.current);
  }, [live, market, bounds, sector, analyst, within, watchOnly, q, sort, status?.loaded, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const sectors = status?.sectors?.[market] ?? [];
  const rows = res?.rows ?? [];

  function setBound(id, side, value) {
    setBounds((b) => ({ ...b, [id]: { ...(b[id] ?? {}), [side]: value.replace(/[^0-9.\-]/g, '') } }));
    setActive(null);
  }
  function clearBound(id) { setBounds((b) => { const n = { ...b }; delete n[id]; return n; }); setActive(null); }
  function clearAll() { setBounds({}); setSector(''); setAnalyst([]); setWithin(null); setWatchOnly(false); setQ(''); setActive(null); }
  function applyPreset(p) {
    setBounds({ ...p.bounds }); setSector(p.sector ?? ''); setAnalyst(p.analyst ?? []); setWithin(p.within ?? null); setWatchOnly(!!p.watchOnly);
    setChips((c) => [...c, ...Object.keys(p.bounds).filter((id) => !c.includes(id))]);
    setActive(p.name); if (p.market) setMarket(p.market);
  }
  function saveScreen() {
    const name = window.prompt('Name this screen', active ?? 'My screen');
    if (!name) return;
    const next = [...saved.filter((s) => s.name !== name), { name, market, sector, bounds, analyst, within, watchOnly }];
    setSaved(next); setActive(name);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ }
  }
  function deleteScreen(name) {
    const next = saved.filter((s) => s.name !== name);
    setSaved(next); if (active === name) setActive(null);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ }
  }
  async function open(symbol) {
    setOpening(symbol);
    try { await openSymbol(symbol); select(symbol); go(`/symbol/${symbol}`); } catch (e) { setErr(`${symbol}: ${e.message} The company page needs the live price feed.`); } finally { setOpening(null); }
  }

  const activeBounds = Object.entries(bounds).filter(([, b]) => (b.min !== '' && b.min != null) || (b.max !== '' && b.max != null));
  const activeCount = activeBounds.length + (sector ? 1 : 0) + (analyst.length ? 1 : 0) + (within ? 1 : 0) + (watchOnly ? 1 : 0);
  const loading = status?.refresh?.running;
  const finding = res
    ? `${int(res.matched)} of ${int(res.loaded)} companies pass${activeCount ? ` ${activeCount} filter${activeCount > 1 ? 's' : ''}` : ''}${res.loaded < res.total ? `; ${int(res.total - res.loaded)} more still loading` : ''}.`
    : live ? 'Loading the universe…' : 'Start server/app.py to screen the Nifty 500 and the S&P 500.';

  const chipLabel = (id) => {
    const f = FIELDS[id];
    const b = bounds[id] ?? {};
    const lo = fmtBound(b.min);
    const hi = fmtBound(b.max);
    if (lo == null && hi == null) return f.label;
    const unit = unitOf(f, market);
    const u = unit === '×' || unit === '%' ? unit : unit ? ` ${unit}` : '';
    return `${f.label} ${lo != null && hi != null ? `${lo}–${hi}` : lo != null ? `≥ ${lo}` : `≤ ${hi}`}${u}`;
  };
  const toggle = (id) => setOpenChip((o) => (o === id ? null : id));
  const more = Object.keys(FIELDS).filter((id) => !chips.includes(id));
  const cols = [...VIEWS[view].cols, ...(extra[view] ?? []).filter((id) => !VIEWS[view].cols.includes(id))];
  const addable = Object.keys(FIELDS).filter((id) => !cols.includes(id));
  async function describe() {
    if (!describeText.trim()) return;
    setDescribing('busy');
    try {
      const r = await describeScreen(describeText.trim(), market);
      const next = {};
      for (const [id, b] of Object.entries(r.bounds ?? {})) if (FIELDS[id]) next[id] = { min: b.min != null ? String(b.min) : '', max: b.max != null ? String(b.max) : '' };
      setBounds(next);
      if (r.sector && sectors.includes(r.sector)) setSector(r.sector);
      setChips((c) => [...c, ...Object.keys(next).filter((id) => !c.includes(id))]);
      setActive(null);
      setDescribing({ note: r.note, model: r.model, count: Object.keys(next).length });
    } catch (e) {
      setDescribing({ error: e.message });
    }
  }

  const head = (id, label, text = false) => (
    <th key={id} className={text ? '' : 'r'} aria-sort={sort.id === id ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {id === 'agents' ? label : (
        <button type="button" onClick={() => setSort((s) => ({ id, dir: s.id === id ? (s.dir === 'asc' ? 'desc' : 'asc') : text ? 'asc' : 'desc' }))} style={{ background: 'none', border: 0, padding: 0, color: sort.id === id ? 'var(--text)' : 'inherit', cursor: 'pointer', font: 'inherit' }}>
          {label}{sort.id === id ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
        </button>
      )}
    </th>
  );
  const cell = (r, id) => {
    if (id === 'analyst') return <td key={id}>{r.analyst ? r.analyst.replace('_', ' ') : <span className="muted">—</span>}{r.analysts ? <span className="xch">{int(r.analysts)}</span> : null}</td>;
    if (id === 'earningsDate' || id === 'exDividendDate') return <td key={id} className="num muted r">{r[id] ? shortDate(String(r[id]).slice(0, 10)) : '—'}</td>;
    if (id === 'agents') { const run = st.runs[r.symbol]; return <td key={id} className="r">{run?.rating ? <span className="pill neutral">{run.rating}</span> : <span className="muted">—</span>}</td>; }
    const f = FIELDS[id];
    const v = r[id];
    return <td key={id} className={`num ${f.tone ? tone(v) : ''}`}>{v == null ? <span className="muted">—</span> : f.fmt(v, market)}</td>;
  };
  const colLabel = (id) => (id === 'analyst' ? 'Analysts say' : id === 'earningsDate' ? 'Results due' : id === 'exDividendDate' ? 'Ex-dividend' : id === 'agents' ? 'Agents' : FIELDS[id].label);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Screener</h1>
          <p className="sub">{MARKETS[market].name}: {finding}{loading ? ` Fundamentals refreshing, ${int(status.refresh.done)} of ${int(status.refresh.total)} done.` : ''}</p>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="label">Universe</div><div className="value num">{status ? int(status.companies) : '—'}<span className="sfx">Nifty 500 + S&amp;P 500</span></div></div>
          <div className="kpi"><div className="label">With fundamentals</div><div className="value num">{status ? int(status.loaded) : '—'}</div></div>
          <div className="kpi" style={{ alignSelf: 'center' }}><button className="btn small" onClick={saveScreen} disabled={!live}>Save screen</button></div>
        </div>
      </div>

      <div className="sc-bar" role="group" aria-label="Filters">
        <Chip label="Describe" active={describing && describing.count > 0} open={openChip === 'describe'} onToggle={() => toggle('describe')} title="Describe a screen in words">
          <div className="field"><label htmlFor="sc-describe">A screen in words</label><textarea id="sc-describe" className="note" rows={3} value={describeText} onChange={(e) => setDescribeText(e.target.value)} placeholder="e.g. profitable mid caps growing sales 15% a year with little debt" autoFocus /></div>
          <div className="pop-foot">
            <span className="notice" style={{ maxWidth: 260 }}>{describing === 'busy' ? 'Asking the quick model…' : describing?.error ? describing.error : describing?.note ? `${describing.count} bound${describing.count === 1 ? '' : 's'} set. ${describing.note}` : 'One request of the daily model quota.'}</span>
            <button className="btn small primary" onClick={describe} disabled={describing === 'busy' || !describeText.trim() || !st.server.llm}>Translate</button>
          </div>
        </Chip>
        <Chip label={MARKETS[market].name} active open={openChip === 'market'} onToggle={() => toggle('market')}>
          <div className="pop-opts">
            {Object.values(MARKETS).map((m) => <button key={m.id} className={`chip ${market === m.id ? 'on' : ''}`} onClick={() => { setMarket(m.id); setSector(''); setOpenChip(null); }}>{m.name}<span className="xch">{m.exchanges}</span></button>)}
          </div>
        </Chip>
        <button type="button" className={`chip ${watchOnly ? 'on' : ''}`} aria-pressed={watchOnly} onClick={() => { setWatchOnly((v) => !v); setActive(null); }}>Watchlist<span className="xch">{watchSymbols.length}</span></button>
        <Chip label={sector || 'Sector'} active={!!sector} open={openChip === 'sector'} onToggle={() => toggle('sector')}>
          <div className="pop-opts">
            <button className={`chip ${!sector ? 'on' : ''}`} onClick={() => { setSector(''); setOpenChip(null); }}>Any</button>
            {sectors.map((s) => <button key={s} className={`chip ${sector === s ? 'on' : ''}`} onClick={() => { setSector(s); setActive(null); setOpenChip(null); }}>{s}</button>)}
          </div>
        </Chip>
        <input className="sc-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ticker or industry" aria-label="Name, ticker or industry contains" />
        {chips.map((id) => {
          const f = FIELDS[id];
          const b = bounds[id] ?? {};
          const unit = unitOf(f, market);
          return (
            <Chip key={id} label={chipLabel(id)} active={(b.min !== '' && b.min != null) || (b.max !== '' && b.max != null)} open={openChip === id} onToggle={() => toggle(id)}>
              <div className="pop-row">
                <div className="field"><label htmlFor={`sc-${id}-min`}>From{unit ? <span className="xch">{unit}</span> : null}</label><input id={`sc-${id}-min`} inputMode="decimal" value={b.min ?? ''} onChange={(e) => setBound(id, 'min', e.target.value)} placeholder="any" autoFocus /></div>
                <div className="field"><label htmlFor={`sc-${id}-max`}>To</label><input id={`sc-${id}-max`} inputMode="decimal" value={b.max ?? ''} onChange={(e) => setBound(id, 'max', e.target.value)} placeholder="any" /></div>
              </div>
              {f.hint && <p className="notice" style={{ margin: '8px 0 0' }}>{f.hint}</p>}
              <div className="pop-foot">
                <span style={{ display: 'flex', gap: 12 }}>
                  <button className="linkbtn" onClick={() => clearBound(id)}>Clear</button>
                  {!DEFAULT_CHIPS.includes(id) && <button className="linkbtn" onClick={() => { clearBound(id); setChips((c) => c.filter((x) => x !== id)); setOpenChip(null); }}>Remove</button>}
                </span>
                <button className="btn small" onClick={() => setOpenChip(null)}>Done</button>
              </div>
            </Chip>
          );
        })}
        <Chip label={analyst.length ? `Analysts: ${analyst.map((a) => ANALYST.find(([k]) => k === a)?.[1]).join(', ')}` : 'Analyst rating'} active={!!analyst.length} open={openChip === 'analyst'} onToggle={() => toggle('analyst')}>
          <div className="pop-opts">
            {ANALYST.map(([k, label]) => <button key={k} className={`chip ${analyst.includes(k) ? 'on' : ''}`} aria-pressed={analyst.includes(k)} onClick={() => { setAnalyst((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k])); setActive(null); }}>{label}</button>)}
          </div>
          <p className="notice" style={{ margin: '8px 0 0' }}>Yahoo Finance's consensus of sell-side analysts, where one exists.</p>
        </Chip>
        <Chip label={within ? `Results within ${within} days` : 'Results due'} active={!!within} open={openChip === 'within'} onToggle={() => toggle('within')}>
          <div className="pop-opts">
            <button className={`chip ${!within ? 'on' : ''}`} onClick={() => { setWithin(null); setOpenChip(null); }}>Any</button>
            {WITHIN.map(([d, label]) => <button key={d} className={`chip ${within === d ? 'on' : ''}`} onClick={() => { setWithin(d); setActive(null); setOpenChip(null); }}>{label}</button>)}
          </div>
        </Chip>
        <Chip label="+ More" active={false} open={openChip === 'more'} onToggle={() => toggle('more')}>
          <div className="pop-opts">
            {more.map((id) => <button key={id} className="chip" onClick={() => { setChips((c) => [...c, id]); setOpenChip(id); }}>{FIELDS[id].label}</button>)}
            {!more.length && <span className="notice">Every field is on the bar.</span>}
          </div>
        </Chip>
        {activeCount > 0 && <button className="linkbtn" onClick={clearAll}>Clear all</button>}
      </div>

      <div className="sc-bar" role="group" aria-label="Screens">
        <span className="label-sm" style={{ margin: 0 }}>Screens</span>
        {PRESETS.map((p) => <button key={p.name} className={`chip ${active === p.name ? 'on' : ''}`} onClick={() => applyPreset(p)}>{p.name}</button>)}
        {saved.map((p) => (
          <span key={p.name} className={`chip ${active === p.name ? 'on' : ''}`} style={{ paddingRight: 4 }}>
            <button onClick={() => applyPreset(p)}>{p.name}</button>
            <button aria-label={`Delete ${p.name}`} title="Delete" onClick={() => deleteScreen(p.name)}>×</button>
          </span>
        ))}
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
          <Chip label="+ Column" active={(extra[view] ?? []).length > 0} open={openChip === 'column'} onToggle={() => toggle('column')} title="Add a column">
            <div className="list">
              {(extra[view] ?? []).map((id) => <button key={id} aria-pressed onClick={() => setExtra((x) => ({ ...x, [view]: x[view].filter((c) => c !== id) }))}><span className="sel">{FIELDS[id].label}</span><span className="muted">remove</span></button>)}
              {addable.map((id) => <button key={id} onClick={() => setExtra((x) => ({ ...x, [view]: [...(x[view] ?? []), id] }))}><span>{FIELDS[id].label}</span></button>)}
            </div>
          </Chip>
          <button className="linkbtn" onClick={() => setTick((t) => t + 1)} title="Run the screen again">Refresh</button>
          <button className="linkbtn" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : panelRef.current?.requestFullscreen?.())} title="Fill the screen">Maximize</button>
        </span>
      </div>

      <section className="panel" aria-label="Results" ref={panelRef}>
        <div className="panel-head">
          <Tabs label="Columns" value={view} onChange={setView} items={Object.entries(VIEWS).map(([id, v]) => ({ id, label: v.label }))} />
          <span className="notice">{res ? `${int(res.matched)} compan${res.matched === 1 ? 'y' : 'ies'}` : ''}{active ? `, ${active}` : ''}</span>
        </div>
        {err && <div className="panel-body"><span className="error">{err}</span></div>}
        {!live && <div className="panel-body"><div className="empty">The screener needs the server: it reads fundamentals for about 1,000 companies that the simulated feed does not have.</div></div>}
        {live && res && !rows.length && <div className="panel-body"><div className="empty">No company passes these filters{res.loaded < res.total ? ' yet; more fundamentals are still loading' : ''}. Loosen one.</div></div>}
        {live && rows.length > 0 && (
          <div className="scroll" style={{ maxHeight: 'calc(100vh - 300px)' }}>
            <table className="tbl two">
              <thead><tr>{head('code', 'Company', true)}{cols.map((id) => head(id, colLabel(id)))}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.symbol} className="link" onClick={() => open(r.symbol)} aria-busy={opening === r.symbol}>
                    <td>
                      <span className="sym">{r.code}</span><span className="xch">{r.exchange}</span>
                      <div className="subline" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}{r.industry ? ` · ${r.industry}` : ''}</div>
                    </td>
                    {cols.map((id) => cell(r, id))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
