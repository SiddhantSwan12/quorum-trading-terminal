import { useState } from 'react';
import Tabs from './Tabs.jsx';
import Px from './Px.jsx';
import { useTerminal, allFills, select, cancelOrder } from '../data/store.js';
import { snapshot } from '../data/account.js';
import { market, quote } from '../data/market.js';
import { BY_SYMBOL } from '../data/universe.js';
import { price, money, pct, int, shortDate, tone, num } from '../lib/format.js';

const Sym = ({ symbol, sel }) => {
  const u = BY_SYMBOL[symbol];
  return <span><span className={`sym ${sel ? 'sel' : ''}`}>{u.code ?? symbol}</span><span className="xch">{u.exchange}</span></span>;
};

export default function Positions({ className = '' }) {
  const st = useTerminal();
  const [tab, setTab] = useState('positions');
  const fills = allFills();
  const acct = snapshot(fills);
  const todays = fills.filter((f) => f.date === market.sessionOf(f.symbol).date);
  const recent = [...fills].reverse().slice(0, 40);

  return (
    <section className={`panel ${className}`} aria-label="Positions, orders and fills">
      <div className="panel-head">
        <Tabs
          label="Account views"
          value={tab}
          onChange={setTab}
          items={[
            { id: 'positions', label: 'Positions', count: acct.positions.length },
            { id: 'orders', label: 'Open orders', count: st.openOrders.length },
            { id: 'fills', label: 'Fills', count: todays.length ? `${todays.length} today` : fills.length },
          ]}
        />
        <span className="num" style={{ fontSize: 12 }}>
          <span className="muted">Unrealised </span>{money(acct.unrealTotal, { sign: true })}
          <span className="muted hide-sm">   Realised </span><span className="hide-sm">{money(acct.realizedTotal, { sign: true })}</span>
        </span>
      </div>
      <div className="scroll" style={{ flex: 1 }}>
        {tab === 'positions' && (
          <table className="tbl">
            <thead>
              <tr>
                <th>Symbol</th>
                <th className="r">Qty</th>
                <th className="r">Avg cost</th>
                <th className="r">Last</th>
                <th className="r">Market value</th>
                <th className="r hide-sm">Weight</th>
                <th className="r">Unrealised</th>
                <th className="r hide-sm">Unreal. %</th>
                <th className="r">Day P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              {acct.positions.length === 0 && <tr><td colSpan={9}><div className="positions-empty"><div><strong>Your first position starts here</strong><p>Choose a symbol and use the order ticket. Your paper positions and P&amp;L will appear here.</p></div><a className="btn small" href="#/watchlist">Browse watchlist <span aria-hidden="true">↗</span></a></div></td></tr>}
              {acct.positions.map((p) => {
                const q = quote(p.symbol);
                return (
                  <tr key={p.symbol} className="link" onClick={() => select(p.symbol)} aria-selected={st.selected === p.symbol}>
                    <td><Sym symbol={p.symbol} sel={st.selected === p.symbol} /></td>
                    <td className="num">{int(p.qty)}</td>
                    <td className="num muted">{price(p.avg, p.ccy)}</td>
                    <td className="num"><Px value={p.last} dir={q.dir}>{price(p.last, p.ccy)}</Px></td>
                    <td className="num">{money(p.value, { ccy: p.ccy })}</td>
                    <td className="num muted hide-sm">{pct(p.weight, { sign: false, digits: 1 })}</td>
                    <td className="num">{money(p.unreal, { sign: true, ccy: p.ccy })}</td>
                    <td className="num muted hide-sm">{pct(p.unrealPct)}</td>
                    <td className={`num ${tone(p.day)}`}>{money(p.day, { sign: true, ccy: p.ccy })}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Total in USD<span className="xch">INR at {num(acct.fx)}</span></td>
                <td colSpan={3} className="muted" style={{ fontSize: 12 }}>Cash {money(acct.cash.USD)} and {money(acct.cash.INR, { ccy: 'INR' })}</td>
                <td className="num">{money(acct.investedUSD)}</td>
                <td className="num muted hide-sm">{pct(acct.investedUSD / acct.netLiq, { sign: false, digits: 1 })}</td>
                <td className="num">{money(acct.unrealTotal, { sign: true })}</td>
                <td className="hide-sm" />
                <td className={`num ${tone(acct.dayPnl)}`}>{money(acct.dayPnl, { sign: true })}</td>
              </tr>
            </tfoot>
          </table>
        )}
        {tab === 'orders' && (
          st.openOrders.length ? (
            <table className="tbl">
              <thead><tr><th>Placed</th><th>Symbol</th><th>Side</th><th className="r">Qty</th><th className="r">Limit</th><th className="r">Value</th><th className="r">Last</th><th /></tr></thead>
              <tbody>
                {st.openOrders.map((o) => {
                  const u = BY_SYMBOL[o.symbol];
                  const q = quote(o.symbol);
                  return (
                    <tr key={o.id}>
                      <td className="num muted">{o.time}</td>
                      <td><Sym symbol={o.symbol} /></td>
                      <td>{o.side === 'buy' ? 'Buy limit' : 'Sell limit'}</td>
                      <td className="num">{int(o.qty)}</td>
                      <td className="num">{price(o.limit, u.ccy)}</td>
                      <td className="num">{money(o.qty * o.limit, { ccy: u.ccy })}</td>
                      <td className="num muted">{price(q.last, u.ccy)}</td>
                      <td className="r"><button className="linkbtn" onClick={() => cancelOrder(o.id)}>Cancel</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div style={{ padding: 16 }}>
              <div className="empty">No open orders. Limit orders rest here until the book reaches your price; click a level in the order book to start one.</div>
            </div>
          )
        )}
        {tab === 'fills' && (
          <table className="tbl">
            <thead><tr><th>Date</th><th>Time</th><th>Symbol</th><th>Side</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Value</th></tr></thead>
            <tbody>
              {recent.length === 0 && <tr><td colSpan={7}><div className="positions-empty"><div><strong>No fills yet</strong><p>Executed paper orders will appear here with their price and time.</p></div></div></td></tr>}
              {recent.map((f) => {
                const u = BY_SYMBOL[f.symbol];
                const today = f.date === market.sessionOf(f.symbol).date;
                return (
                  <tr key={f.id}>
                    <td className="num muted">{today ? 'Today' : shortDate(f.date)}</td>
                    <td className="num muted">{f.time} {u.market === 'IN' ? 'IST' : 'ET'}</td>
                    <td><Sym symbol={f.symbol} /></td>
                    <td>{f.side === 'buy' ? 'Bought' : 'Sold'}{f.sample && <span className="xch">sample</span>}</td>
                    <td className="num">{int(f.qty)}</td>
                    <td className="num">{price(f.price, u.ccy)}</td>
                    <td className="num">{money(f.qty * f.price, { ccy: u.ccy })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
