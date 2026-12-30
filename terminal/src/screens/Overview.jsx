import { useLayoutEffect, useRef, useState } from 'react';
import Watchlist from '../components/Watchlist.jsx';
import OrderBook from '../components/OrderBook.jsx';
import Positions from '../components/Positions.jsx';
import OrderEntry from '../components/OrderEntry.jsx';
import PriceChart from '../components/PriceChart.jsx';
import Tabs from '../components/Tabs.jsx';
import Px from '../components/Px.jsx';
import { useTerminal, allFills } from '../data/store.js';
import { quote, market } from '../data/market.js';
import { BY_SYMBOL } from '../data/universe.js';
import { snapshot } from '../data/account.js';
import { price, chg, pct, money, vol, longDate, shortDate, tone, num } from '../lib/format.js';

export function AccountStrip({ acct }) {
  return (
    <div className="kpis" aria-label="Account">
      <div className="kpi">
        <div className="label">Net liquidation, USD</div>
        <div className="value lead num">{money(acct.netLiq)}</div>
      </div>
      <div className="kpi">
        <div className="label">Day P&amp;L</div>
        <div className={`value num ${tone(acct.dayPnl)}`}>{money(acct.dayPnl, { sign: true })}<span className="sfx">{pct(acct.dayPnl / acct.prevNetLiq)}</span></div>
      </div>
      <div className="kpi">
        <div className="label">Cash</div>
        <div className="value num">{money(acct.cash.USD)}<span className="sfx">{money(acct.cash.INR, { ccy: 'INR' })}</span></div>
      </div>
      <div className="kpi">
        <div className="label">USD/INR</div>
        <div className="value num">{num(acct.fx)}<span className="sfx">{market.fx.source === 'sample' ? 'sample' : 'Yahoo'}</span></div>
      </div>
    </div>
  );
}

/** The finding: which holding moved the book most today, from the same rows the table shows. */
function finding(acct) {
  const top = [...acct.positions].sort((a, b) => Math.abs(b.dayUSD) - Math.abs(a.dayUSD))[0];
  if (!top) return 'No positions yet. Choose a symbol and place a paper order.';
  const native = top.ccy === 'INR' ? ` (${money(top.day, { sign: true, ccy: 'INR' })})` : '';
  return `${top.code} accounts for ${money(top.dayUSD, { sign: true })}${native} of today’s ${money(acct.dayPnl, { sign: true })}.`;
}

/** The agents' latest verdicts, newest first, from the finished runs the store keeps. */
function verdicts(runs) {
  const done = Object.values(runs).filter((r) => r.status === 'done' && r.rating && !r.sample).sort((a, b) => (b.date > a.date ? 1 : -1)).slice(0, 4);
  if (!done.length) return '';
  return ` Agents’ latest: ${done.map((r) => `${BY_SYMBOL[r.symbol]?.code ?? r.symbol} ${r.rating} (${shortDate(r.date)})`).join(', ')}.`;
}

function ChartPanel({ className }) {
  const st = useTerminal();
  const q = quote(st.selected);
  const u = BY_SYMBOL[st.selected];
  const P = (v) => price(v, q.ccy);
  return (
    <section className={`panel ${className}`} aria-labelledby="ch-h">
      <div className="panel-head chart-heading">
        <div className="chart-company">
          <h2 id="ch-h"><a href={`#/symbol/${q.symbol}`}>{q.code}</a><span className="xch">{u.exchange}</span></h2>
          <span className="muted company-name">{q.name}</span>
          <a className="linkbtn research-link" href={`#/symbol/${q.symbol}`}>Company research <span aria-hidden="true">↗</span></a>
        </div>
        <div className="chart-price-row">
          <span className="num chart-price"><Px value={q.last} dir={q.dir}>{P(q.last)}</Px></span>
          <span className={`num ${tone(q.change)}`}>{chg(q.change)} <span>{pct(q.changePct)}</span></span>
        </div>
      </div>
      <div className="panel-body" style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: 0 }}>
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <AutoHeightChart symbol={q.symbol} />
        </div>
      </div>
    </section>
  );
}

function AutoHeightChart({ symbol }) {
  const box = useRef(null);
  const [h, setH] = useState(260);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setH(Math.max(140, Math.round(e.contentRect.height))));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  return <div ref={box} style={{ height: '100%' }}><PriceChart symbol={symbol} height={h} /></div>;
}

export default function Overview() {
  const st = useTerminal();
  const acct = snapshot(allFills());
  return (
    <>
      <div className="title-row overview-title">
        <div>
          <h1>Overview</h1>
          <p className="sub">{finding(acct)}{verdicts(st.runs)}</p>
        </div>
        <span className="session-date">{longDate(market.sessions.US.date)} · New York session</span>
      </div>
      <AccountStrip acct={acct} />
      <div className="ov-grid">
        <Watchlist className="a-watch" />
        <ChartPanel className="a-chart" />
        <OrderBook className="a-book" />
        <Positions className="a-pos" />
        <OrderEntry className="a-entry" />
      </div>
    </>
  );
}
