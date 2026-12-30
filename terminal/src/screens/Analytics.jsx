import { useState } from 'react';
import Tabs from '../components/Tabs.jsx';
import LineChart from '../components/LineChart.jsx';
import { useTerminal, allFills, select } from '../data/store.js';
import { snapshot, equityCurve, ACCOUNT } from '../data/account.js';
import { market, toUSD } from '../data/market.js';
import { BY_SYMBOL } from '../data/universe.js';
import { num, money, pct, shortDate, longDate, tone } from '../lib/format.js';

const RANGES = [{ id: '1W', n: 6 }, { id: '1M', n: 22 }, { id: '3M', n: 64 }, { id: 'All', n: Infinity }];

function maxDrawdown(curve) {
  let peak = -Infinity;
  let dd = 0;
  for (const p of curve) { peak = Math.max(peak, p.v); dd = Math.min(dd, p.v / peak - 1); }
  return dd;
}

function downloadCsv(fills) {
  const rows = [['date', 'time', 'symbol', 'exchange', 'currency', 'side', 'qty', 'price', 'value']].concat(
    fills.map((f) => { const u = BY_SYMBOL[f.symbol]; return [f.date, f.time, f.symbol, u.exchange, u.ccy, f.side, f.qty, f.price.toFixed(2), (f.qty * f.price).toFixed(2)]; }),
  );
  const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${ACCOUNT.id}-fills-${market.sessions.US.date}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function Analytics() {
  useTerminal();
  const [tab, setTab] = useState('performance');
  const [range, setRange] = useState('All');
  const fills = allFills();
  const acct = snapshot(fills);
  const curve = equityCurve(fills);
  const start = curve[0];
  const lastPt = curve[curve.length - 1];
  const ret = lastPt.v / acct.depositUSD - 1;
  const spyRet = lastPt.spy / start.spy - 1;
  const niftyRet = lastPt.nifty / start.nifty - 1;
  const dd = maxDrawdown(curve);

  // Contribution since open, in USD: realised on closed lots plus unrealised on what is held.
  const contrib = {};
  for (const [s, v] of Object.entries(acct.realized)) contrib[s] = (contrib[s] ?? 0) + toUSD(v, BY_SYMBOL[s].ccy);
  for (const p of acct.positions) contrib[p.symbol] = (contrib[p.symbol] ?? 0) + p.unrealUSD;
  const totalPnl = lastPt.v - acct.depositUSD;
  const ranked = Object.entries(contrib).map(([symbol, v]) => ({ symbol, v })).sort((a, b) => b.v - a.v);
  console.assert(Math.abs(ranked.reduce((a, r) => a + r.v, 0) - totalPnl) < 0.5, 'contributions sum to the account P&L');

  const n = RANGES.find((r) => r.id === range).n;
  const view = curve.slice(-Math.min(n, curve.length));
  const base = view[0];
  const pts = view.map((p, i) => ({ x: i, v: p.v, date: p.date }));
  const spyPts = view.map((p, i) => ({ x: i, v: base.v * (p.spy / base.spy), date: p.date }));
  const niftyPts = view.map((p, i) => ({ x: i, v: base.v * (p.nifty / base.nifty), date: p.date }));
  const step = Math.max(1, Math.ceil(view.length / 6));
  const xTicks = [];
  for (let i = step; i < view.length; i += step) xTicks.push({ x: i, label: shortDate(view[i].date) });

  // Daily table, newest first.
  const days = curve.map((p, i) => {
    const prev = curve[i - 1];
    return {
      date: p.date,
      v: p.v,
      pnl: prev ? p.v - prev.v : p.v - acct.depositUSD,
      r: prev ? p.v / prev.v - 1 : p.v / acct.depositUSD - 1,
      spy: prev ? p.spy / prev.spy - 1 : null,
      nifty: prev ? p.nifty / prev.nifty - 1 : null,
      fills: fills.filter((f) => f.date === p.date).length,
      cum: p.v / acct.depositUSD - 1,
      live: p.live,
    };
  }).reverse().slice(0, 12);

  return (
    <>
      <div className="title-row" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>Analytics</h1>
          <p className="sub" style={{ fontSize: 16, margin: '2px 0 0' }}>Since {longDate(ACCOUNT.opened)}, in USD with rupees at {num(acct.fx)}</p>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="label">Return since open</div><div className={`value lead num ${tone(ret)}`}>{pct(ret)}</div></div>
          <div className="kpi"><div className="label">S&amp;P 500, same days</div><div className="value num">{pct(spyRet)}</div></div>
          <div className="kpi"><div className="label">Nifty 50, same days</div><div className="value num">{pct(niftyRet)}</div></div>
          <div className="kpi hide-sm"><div className="label">Max drawdown</div><div className="value num">{pct(dd)}</div></div>
          <div className="kpi" style={{ alignSelf: 'center' }}><button className="btn small" onClick={() => downloadCsv(fills)}>Export fills</button></div>
        </div>
      </div>

      <Tabs className="page" label="Analytics views" value={tab} onChange={setTab} items={[{ id: 'performance', label: 'Performance' }, { id: 'exposure', label: 'Exposure' }]} />

      {tab === 'performance' && (
        <>
          <div className="an-row">
            <section className="panel" aria-labelledby="ct-h">
              <div className="panel-head">
                <h2 id="ct-h">Contribution since open</h2>
                <span className="num muted" style={{ fontSize: 12 }}>Total {money(totalPnl, { sign: true })}</span>
              </div>
              <div className="panel-body" style={{ paddingTop: 6 }}>
                {ranked.map((r) => {
                  const held = acct.positions.find((p) => p.symbol === r.symbol);
                  const u = BY_SYMBOL[r.symbol];
                  return (
                    <a key={r.symbol} href={`#/symbol/${r.symbol}`} onClick={() => select(r.symbol)} className="rank-row">
                      <span><span className="sym">{u.code ?? r.symbol}</span><span className="xch">{u.exchange}</span></span>
                      <span className="muted rank-name">{u.name}{held ? '' : ', closed'}</span>
                      <span className="num muted">{pct(r.v / Math.abs(totalPnl), { digits: 1 })}</span>
                      <span className="num">{money(r.v, { sign: true })}</span>
                    </a>
                  );
                })}
                <p className="notice" style={{ margin: '10px 0 0' }}>Share of the account’s total P&amp;L in USD. Closed positions count their realised gain.</p>
              </div>
            </section>

            <section className="panel" aria-labelledby="eq-h">
              <div className="panel-head">
                <h2 id="eq-h">Equity <span className="num" style={{ fontWeight: 400, marginLeft: 8 }}>{money(lastPt.v)}</span></h2>
                <span className="legend">
                  <span><i />Account</span>
                  <span><i className="dash" />S&amp;P 500, rebased</span>
                  <span><i className="dot" />Nifty 50, rebased</span>
                </span>
              </div>
              <div className="panel-body" style={{ paddingTop: 10 }}>
                <LineChart
                  label="Account equity against the S&P 500 and the Nifty 50, rebased"
                  series={[
                    { points: pts, name: 'Account', fill: true },
                    { points: spyPts, name: 'SPY', stroke: 'var(--muted)', width: 1, dash: '4 3' },
                    { points: niftyPts, name: 'Nifty', stroke: 'var(--muted)', width: 1, dash: '1 3' },
                  ]}
                  domain={[0, pts.length - 1]}
                  xTicks={xTicks}
                  yFormat={(v) => (v >= 1000 ? `${num(v / 1000, 1)}k` : num(v))}
                  height={Math.max(236, ranked.length * 30 + 4)}
                  tip={(p) => `${longDate(p.date)}  ${money(p.v)}`}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <Tabs className="small" label="Range" value={range} onChange={setRange} items={RANGES.map((r) => r.id)} />
                  <span className="notice">Priced at each close; today at the last trade. Benchmarks via SPY and NIFTYBEES.</span>
                </div>
              </div>
            </section>
          </div>

          <h2 className="section-title" style={{ marginTop: 40 }}>Daily P&amp;L</h2>
          <section className="panel" aria-label="Daily P&L">
            <div className="scroll">
              <table className="tbl tall">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="r">Equity at close</th>
                    <th className="r">Day P&amp;L</th>
                    <th className="r">Day return</th>
                    <th className="r hide-sm">S&amp;P 500</th>
                    <th className="r hide-sm">Nifty 50</th>
                    <th className="r hide-sm">Fills</th>
                    <th className="r">Since open</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.date}>
                      <td className="num">{d.date}{d.live && <span className="muted">  today, live</span>}</td>
                      <td className="num">{money(d.v)}</td>
                      <td className={`num ${tone(d.pnl)}`}>{money(d.pnl, { sign: true })}</td>
                      <td className="num">{pct(d.r)}</td>
                      <td className="num muted hide-sm">{pct(d.spy)}</td>
                      <td className="num muted hide-sm">{pct(d.nifty)}</td>
                      <td className="num muted hide-sm">{d.fills || 0}</td>
                      <td className="num">{pct(d.cum)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'exposure' && <Exposure acct={acct} />}
    </>
  );
}

function Exposure({ acct }) {
  const sectors = {};
  const markets = { 'United States': 0, India: 0 };
  for (const p of acct.positions) {
    const s = BY_SYMBOL[p.symbol].sector;
    sectors[s] = (sectors[s] ?? 0) + p.valueUSD;
    markets[p.market === 'US' ? 'United States' : 'India'] += p.valueUSD;
  }
  const sectorRows = Object.entries(sectors).map(([name, v]) => ({ name, v })).sort((a, b) => b.v - a.v);
  const marketRows = [
    ...Object.entries(markets).map(([name, v]) => ({ name, v })),
    { name: 'Cash, USD', v: acct.cash.USD },
    { name: 'Cash, INR', v: toUSD(acct.cash.INR, 'INR') },
  ].sort((a, b) => b.v - a.v);
  const top = acct.positions[0];
  return (
    <>
      <p className="sub" style={{ margin: '-8px 0 20px', color: 'var(--muted)' }}>
        {top ? `${top.code} is the largest position at ${pct(top.weight, { sign: false, digits: 1 })} of net liquidation; India is ${pct(markets.India / acct.netLiq, { sign: false, digits: 1 })} of the book and cash ${pct(acct.cashUSD / acct.netLiq, { sign: false, digits: 1 })}.` : 'No positions.'}
      </p>
      <div className="an-row">
        <section className="panel" aria-labelledby="wp-h">
          <div className="panel-head"><h2 id="wp-h">Weight by position</h2><span className="num muted" style={{ fontSize: 12 }}>of {money(acct.netLiq)}</span></div>
          <div className="panel-body"><BarList rows={acct.positions.map((p) => ({ name: `${p.code} · ${BY_SYMBOL[p.symbol].exchange}`, v: p.valueUSD, share: p.weight }))} /></div>
        </section>
        <div style={{ display: 'grid', gap: 'var(--gap)', alignContent: 'start' }}>
          <section className="panel" aria-labelledby="wm-h">
            <div className="panel-head"><h2 id="wm-h">Weight by market</h2></div>
            <div className="panel-body"><BarList rows={marketRows.map((r) => ({ ...r, share: r.v / acct.netLiq }))} /></div>
          </section>
          <section className="panel" aria-labelledby="ws-h">
            <div className="panel-head"><h2 id="ws-h">Weight by sector</h2><span className="num muted" style={{ fontSize: 12 }}>Positions only</span></div>
            <div className="panel-body"><BarList rows={sectorRows.map((r) => ({ name: r.name, v: r.v, share: r.v / acct.netLiq }))} /></div>
          </section>
        </div>
      </div>
    </>
  );
}

/** A ranked bar list: label, a 2px proportional bar, the value. The top item in ink, the rest grey. */
function BarList({ rows }) {
  const max = Math.max(...rows.map((r) => r.share));
  return (
    <div>
      {rows.map((r, i) => (
        <div key={r.name} className="barlist-row">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: i === 0 ? 'var(--text)' : 'var(--muted)' }}>{r.name}</span>
            <span className="num">{pct(r.share, { sign: false, digits: 1 })} <span className="muted">{money(r.v, { digits: 0 })}</span></span>
          </div>
          <div style={{ height: 2, marginTop: 6, background: 'var(--raised)' }}>
            <div style={{ height: 2, width: `${(r.share / max) * 88}%`, background: i === 0 ? 'var(--accent)' : 'var(--muted)' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
