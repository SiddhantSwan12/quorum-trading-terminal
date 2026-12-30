import { useMemo, useState } from 'react';
import PriceChart from '../components/PriceChart.jsx';
import LineChart from '../components/LineChart.jsx';
import Tabs from '../components/Tabs.jsx';
import { useTerminal, setChart } from '../data/store.js';
import { market } from '../data/market.js';
import { useBars, isoOf, INTERVALS } from '../data/bars.js';
import { BY_SYMBOL, UNIVERSE } from '../data/universe.js';
import { smaCrossover } from '../lib/backtest.js';
import { IN_DELIVERY } from '../lib/charges.js';
import { money, num, pct, price, int, shortDate, tone } from '../lib/format.js';
import './research-lab.css';

const INITIAL = { fast: '20', slow: '50', capital: '100000', commissionBps: '5', slippageBps: '5', brokerage: '0', dp: String(IN_DELIVERY.dp), start: '', end: '' };
const pc = (rate) => +(rate * 100).toPrecision(3); // a rate as a percentage without float noise
const known = () => UNIVERSE.filter((u) => market.symbols[u.symbol]);

function SymbolField({ id, value, onChange, label = 'Company' }) {
  return <div className="field"><label htmlFor={id}>{label}</label><select className="select" id={id} value={value} onChange={(e) => onChange(e.target.value)}>{known().map((u) => <option key={u.symbol} value={u.symbol}>{u.code ?? u.symbol} · {u.name}</option>)}</select></div>;
}

function Backtest() {
  const st = useTerminal();
  const [symbol, setSymbol] = useState(st.selected);
  const [draft, setDraft] = useState(INITIAL);
  const [settings, setSettings] = useState(INITIAL);
  const [allFills, setAllFills] = useState(false);
  const feed = useBars(symbol, '1d', '5y');
  const u = BY_SYMBOL[symbol];
  const session = market.sessions[u.market];
  const india = u.market === 'IN'; // Indian listings pay itemised delivery charges instead of a commission rate
  // Never score an unfinished daily close. Market clocks are exchange-specific.
  const bars = (feed.bars ?? []).filter((b) => !(market.isOpen(u.market) && isoOf(b.time) >= session.date));
  const result = useMemo(() => {
    if (!bars.length) return { data: null, error: null };
    try { return { data: smaCrossover(bars, { ...settings, fast: Number(settings.fast), slow: Number(settings.slow), capital: Number(settings.capital), commissionBps: Number(settings.commissionBps), slippageBps: Number(settings.slippageBps), costModel: india ? 'in-delivery' : 'bps', brokerage: Number(settings.brokerage), dp: Number(settings.dp) }), error: null }; }
    catch (e) { return { data: null, error: e.message }; }
  }, [JSON.stringify(bars), settings, india]); // data is small, and simulated bars are rebuilt on ticks
  const r = result.data;
  const shownFills = r ? (allFills ? r.fills : r.fills.slice(-12)).slice().reverse() : [];
  const pts = r?.curve.map((p) => ({ x: p.time, v: p.equity, date: isoOf(p.time) })) ?? [];
  const benchmark = r?.curve.map((p) => ({ x: p.time, v: p.benchmark, date: isoOf(p.time) })) ?? [];
  const step = Math.max(1, Math.ceil(pts.length / 5));
  const spansYears = pts.length > 1 && pts[0].date.slice(0, 4) !== pts[pts.length - 1].date.slice(0, 4);
  const ticks = pts.filter((_, i) => i % step === 0).map((p) => ({ x: p.x, label: spansYears ? p.date.slice(0, 7) : shortDate(p.date) }));
  const update = (key) => (e) => setDraft((v) => ({ ...v, [key]: e.target.value }));
  const inputs = [
    ['fast', 'Fast SMA, sessions', 'number', 2, 499, 1], ['slow', 'Slow SMA, sessions', 'number', 3, 500, 1],
    ['capital', `Starting capital, ${u.ccy}`, 'number', 1, undefined, 'any'],
    ...(india
      ? [['brokerage', `Brokerage per order, ${u.ccy}`, 'number', 0, 1000, 'any'], ['dp', `DP charge per sale, ${u.ccy}`, 'number', 0, 1000, 'any']]
      : [['commissionBps', 'Commission per fill, bps', 'number', 0, 1000, 'any']]),
    ['slippageBps', 'Slippage per fill, bps', 'number', 0, 1000, 'any'],
  ];
  const cb = r?.chargeBreakdown;
  return <div className="lab-backtest">
    <section className="panel lab-settings" aria-labelledby="lab-strategy">
      <div className="panel-head"><h2 id="lab-strategy">SMA crossover</h2><span className="notice">Long or cash</span></div>
      <form className="panel-body" onSubmit={(e) => { e.preventDefault(); setSettings({ ...draft }); }}>
        <SymbolField id="bt-symbol" value={symbol} onChange={setSymbol} />
        <div className="lab-fields">{inputs.map(([key, label, type, min, max, step]) => <div className="field" key={key}><label htmlFor={`bt-${key}`}>{label}</label><input required id={`bt-${key}`} type={type} value={draft[key]} min={min} max={max} step={step} onChange={update(key)} /></div>)}</div>
        <div className="lab-fields"><div className="field"><label htmlFor="bt-start">From, optional</label><input id="bt-start" type="date" value={draft.start} onChange={update('start')} /></div><div className="field"><label htmlFor="bt-end">Through, optional</label><input id="bt-end" type="date" value={draft.end} onChange={update('end')} /></div></div>
        <button className="btn primary" type="submit" disabled={!!feed.loading}>Run backtest</button>
        {JSON.stringify(draft) !== JSON.stringify(settings) && <p className="notice" role="status">Settings changed. Run the backtest to update the results.</p>}
        <p className="notice">A cross above buys whole shares at the next session’s open. A cross below sells at the next open. {india ? `Indian delivery charges: STT ${pc(IN_DELIVERY.stt)}% each side, stamp duty ${pc(IN_DELIVERY.stamp)}% on buys, NSE ${pc(IN_DELIVERY.exchange)}% and SEBI ${pc(IN_DELIVERY.sebi)}% each side, the DP charge on each sale, and ${pc(IN_DELIVERY.gst)}% GST on brokerage, exchange, SEBI and DP charges. Rates change; check your broker’s contract note. Slippage applies` : 'Costs apply'} to both sides; 1 bp is 0.01%. No leverage or short selling.</p>
        <p className="notice">Earlier loaded bars provide SMA warm-up. The first eligible crossover starts trading; a position is not assumed at the beginning. The final open position stays marked at the last close.</p>
      </form>
    </section>
    <div className="lab-results">
      <div className={`lab-data-note ${feed.source === 'simulated' ? 'lab-simulated' : ''}`} role="status">{feed.source === 'simulated' ? 'Simulated history. These results are a demonstration, not a test on real prices.' : 'Yahoo Finance daily history. Results use the bars currently available, not a point-in-time research database.'} {bars.length ? `${int(bars.length)} completed bars loaded, ${isoOf(bars[0].time)} to ${isoOf(bars[bars.length - 1].time)}.` : ''}</div>
      {feed.loading && <div className="empty" role="status">Loading daily history…</div>}
      {feed.error && <div className="error" role="alert">{feed.error}</div>}
      {result.error && <div className="error" role="alert">{result.error}</div>}
      {!feed.loading && !feed.error && !result.error && !r && <div className="empty">No completed daily bars are available for this company yet.</div>}
      {r && !r.curve.length && <div className="empty">No bars fall within those dates. Choose a date range within the loaded history.</div>}
      {r && r.curve.length > 0 && <>
        {r.insufficient && <div className="empty">This history is shorter than the slow SMA’s warm-up. No signals can be evaluated. Load a longer history or reduce the SMA periods.</div>}
        <div className="lab-metrics" aria-label="Backtest results">
          <div className="kpi"><div className="label">Strategy return</div><div className={`value lead num ${tone(r.return)}`}>{pct(r.return)}</div><div className="notice num">{money(r.finalEquity, { ccy: u.ccy })} final equity</div></div>
          <div className="kpi"><div className="label">Buy and hold, same dates</div><div className="value num">{pct(r.benchmarkReturn)}</div><div className="notice">Same initial capital and entry costs</div></div>
          <div className="kpi"><div className="label">Maximum drawdown</div><div className="value num">{pct(r.maxDrawdown)}</div><div className="notice">Daily close to peak</div></div>
          <div className="kpi"><div className="label">Closed trades</div><div className="value num">{r.trades.length}</div><div className="notice">{r.winRate == null ? 'Win rate unavailable' : `${pct(r.winRate, { sign: false, digits: 0 })} won`}</div></div>
        </div>
        <section className="panel" aria-labelledby="lab-equity">
          <div className="panel-head"><h2 id="lab-equity">Equity, {u.ccy}</h2><span className="legend"><span><i />Strategy</span><span><i className="dash" />Buy and hold</span></span></div>
          <div className="panel-body"><LineChart label={`${u.code ?? symbol} SMA crossover equity and buy-and-hold equity, ${u.ccy}`} series={[{ points: pts, name: 'Strategy' }, { points: benchmark, name: 'Buy and hold', stroke: 'var(--muted)', dash: '4 3' }]} domain={[pts[0].x, pts[pts.length - 1].x]} xTicks={ticks} yFormat={(v) => Math.abs(v) >= 1000 ? `${num(v / 1000, 1)}k` : num(v)} height={250} lastTag={false} tip={(p) => `${p.date} · Strategy ${money(p.v, { ccy: u.ccy })}`} /></div>
          <div className="lab-summary"><span>{settings.fast}/{settings.slow} SMA · {india ? `delivery charges, ${money(Number(settings.brokerage), { ccy: u.ccy })} brokerage an order` : `${settings.commissionBps} bps commission`} · {settings.slippageBps} bps slippage</span><span>{india ? 'Charges' : 'Fees'} {money(r.totalFees, { ccy: u.ccy })} · In market {pct(r.exposure, { sign: false, digits: 0 })}</span></div>
          {cb && r.totalFees > 0 && <div className="lab-summary"><span>STT {money(cb.stt, { ccy: u.ccy })} · stamp duty {money(cb.stamp, { ccy: u.ccy })} · exchange and SEBI {money(cb.exchange + cb.sebi, { ccy: u.ccy })} · DP {money(cb.dp, { ccy: u.ccy })} · GST {money(cb.gst, { ccy: u.ccy })}{cb.brokerage ? ` · brokerage ${money(cb.brokerage, { ccy: u.ccy })}` : ''}</span></div>}
        </section>
        <section className="panel" aria-labelledby="lab-trades">
          <div className="panel-head"><h2 id="lab-trades">Executed orders</h2><span className="notice">{allFills || r.fills.length <= 12 ? r.fills.length : `Latest 12 of ${r.fills.length}`} fills · hypothetical</span>{r.fills.length > 12 && <button type="button" className="linkbtn" aria-expanded={allFills} onClick={() => setAllFills((v) => !v)}>{allFills ? 'Show latest' : 'Show all'}</button>}</div>
          <div className="scroll"><table className="tbl"><thead><tr><th>Signal close</th><th>Execution open</th><th>Side</th><th className="r">Shares</th><th className="r">Fill price</th><th className="r">{india ? 'Charges' : 'Commission'}</th></tr></thead><tbody>{shownFills.map((f, i) => <tr key={i}><td className="num muted">{isoOf(f.signalTime)}</td><td className="num">{isoOf(f.time)}</td><td>{f.side === 'buy' ? 'Buy' : 'Sell'}</td><td className="num">{int(f.shares)}</td><td className="num">{price(f.price, u.ccy)}</td><td className="num">{money(f.commission, { ccy: u.ccy })}</td></tr>)}</tbody></table></div>
          {!r.fills.length && <div className="panel-body notice">No executable crossovers in this window. A signal on the last bar cannot fill without the next session.</div>}
          {r.openPosition && <p className="lab-summary">{int(r.shares)} shares remain open. Unrealised P&amp;L including the entry fee: {money(r.openPosition.unrealised, { ccy: u.ccy, sign: true })}. No closing fee is assumed.</p>}
        </section>
        <p className="notice">Dividends are not separately credited; historical adjustments follow the source feed. {india ? 'Capital-gains tax' : 'Taxes'}, financing, spread variation and market impact are not modelled. No trades are placed in your paper account.</p>
      </>}
    </div>
  </div>;
}

function MultiChart() {
  const st = useTerminal();
  const [count, setCount] = useState(2);
  const [symbols, setSymbols] = useState(() => [st.selected, ...known().map((u) => u.symbol).filter((s) => s !== st.selected)].slice(0, 4));
  return <>
    <div className="lab-chart-controls"><Tabs label="Chart layout" value={String(count)} onChange={(v) => setCount(Number(v))} items={[{ id: '2', label: 'Two charts' }, { id: '4', label: 'Four charts' }]} /><div className="field"><label htmlFor="lab-interval">Shared interval</label><select id="lab-interval" className="select" value={st.chart.interval} onChange={(e) => { const iv = INTERVALS.find((v) => v.id === e.target.value); setChart({ interval: iv.id, period: iv.period }); }}>{INTERVALS.map((iv) => <option key={iv.id} value={iv.id}>{iv.label}</option>)}</select></div><span className="notice">Interval, range, style and indicators are shared across panes.</span></div>
    <div className={`lab-chart-grid panes-${count}`}>{symbols.slice(0, count).map((symbol, i) => <section className="panel" key={i} aria-label={`Chart pane ${i + 1}`}><div className="panel-body lab-pane-select"><SymbolField id={`lab-symbol-${i}`} label={`Company in pane ${i + 1}`} value={symbol} onChange={(next) => setSymbols((old) => old.map((s, at) => at === i ? next : s))} /><a className="linkbtn" href={`#/symbol/${symbol}`}>Research company ↗</a></div><PriceChart symbol={symbol} height={count === 4 ? 340 : 420} syncGroup="research-lab" /></section>)}</div>
    <p className="notice lab-footnote">Pan and zoom share the visible time range where histories overlap; crosshairs stay independent. Each pane uses its company’s exchange clock and available history. Drawings stay attached to their company. Forecasts, when available, are projections rather than observations.</p>
  </>;
}

export default function ResearchLab() {
  const [view, setView] = useState('backtest');
  return <div className="research-lab"><div className="title-row"><div><h1>Research lab</h1><p className="sub">Test a moving-average rule against history, or compare companies in one workspace.</p></div></div><Tabs className="page" label="Research lab views" value={view} onChange={setView} items={[{ id: 'backtest', label: 'Backtest' }, { id: 'charts', label: 'Multi-chart' }]} />{view === 'backtest' ? <Backtest /> : <MultiChart />}</div>;
}
