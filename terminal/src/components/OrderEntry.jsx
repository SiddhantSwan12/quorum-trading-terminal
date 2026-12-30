import { useEffect, useMemo, useRef, useState } from 'react';
import Tabs from './Tabs.jsx';
import { useTerminal, placeOrder, allFills, setLimits, estimateCharges } from '../data/store.js';
import { orderBook, market } from '../data/market.js';
import { BY_SYMBOL } from '../data/universe.js';
import { replay, snapshot } from '../data/account.js';
import { defaultStop, sizeByRisk, gate } from '../lib/discipline.js';
import { price, money, int, pct } from '../lib/format.js';

/**
 * Paper orders only. Buy or sell, market or limit, a quantity. A buy is sized from the risk budget
 * and the stop, and passes the pre-trade gate before it can be placed.
 */
export default function OrderEntry({ className = '' }) {
  const st = useTerminal();
  const sym = st.selected;
  const u = BY_SYMBOL[sym];
  const code = u.code ?? sym;
  const [side, setSide] = useState('buy');
  const [type, setType] = useState('market');
  const [qty, setQty] = useState('10');
  const [limit, setLimit] = useState('');
  const [stop, setStop] = useState('');
  const [risk, setRisk] = useState(null); // null = the account's limit
  const [msg, setMsg] = useState(null);
  const [showLimits, setShowLimits] = useState(false);
  const [showGate, setShowGate] = useState(false);

  const book = orderBook(sym);
  const live = market.mode === 'live';
  // Live mode fills at the last trade; the simulated book has a real touch.
  const touch = live ? market.symbols[sym].last : side === 'buy' ? book.asks[0].price : book.bids[0].price;
  // A new symbol or side starts its limit at the touch and its stop two ATRs under, unless a click on the book just set it.
  // Both start again when the live feed replaces the simulated prices they were worked out from.
  const fromBook = useRef(false);
  useEffect(() => {
    if (fromBook.current) { fromBook.current = false; return; }
    setLimit(touch.toFixed(2));
    setMsg(null);
  }, [sym, side, live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setStop(defaultStop(sym, touch).toFixed(2)); }, [sym, live]); // eslint-disable-line react-hooks/exhaustive-deps
  // A click on the book sets the side, the type and the price.
  useEffect(() => {
    if (!st.ticket || st.ticket.symbol !== sym) return;
    fromBook.current = st.ticket.side !== side;
    setSide(st.ticket.side);
    setType('limit');
    setLimit(st.ticket.limit.toFixed(2));
    setMsg(null);
  }, [st.ticket?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const fills = allFills();
  const { pos, cash, closed } = replay(fills);
  const acct = useMemo(() => snapshot(fills), [fills.length, market.version, market.fx.USDINR]); // eslint-disable-line react-hooks/exhaustive-deps
  const held = pos[sym]?.qty ?? 0;
  const q = Math.floor(Number(qty)) || 0;
  const px = type === 'market' ? touch : Number(limit) || 0;
  const est = q * px;
  const charges = estimateCharges(sym, side, est);
  const open = market.isOpen(u.market);
  // Buy charges are proportional (no brokerage), so one share's rate sizes Max with room for them.
  const buyRate = estimateCharges(sym, 'buy', 100000) / 100000;
  const maxQty = side === 'buy' ? Math.floor(cash[u.ccy] / ((px || touch) * (1 + buyRate))) : held;
  const P = (v) => price(v, u.ccy);
  const riskPct = risk == null ? st.limits.riskPerTrade : Number(risk) / 100;
  const stopN = Number(stop) || 0;
  const sized = sizeByRisk({ symbol: sym, entry: px || touch, stop: stopN, riskPct, netLiqUSD: acct.netLiq });
  const checks = side === 'buy' && q > 0 ? gate({ symbol: sym, side, qty: q, entry: px || touch, stop: stopN, acct, closed, limits: st.limits }) : [];
  const blocked = checks.filter((c) => !c.ok && c.blocking);

  function submit(e) {
    e.preventDefault();
    setMsg(placeOrder({ symbol: sym, side, type, qty, limit, stop: stopN }));
  }

  return (
    <section className={`panel ${className}`} aria-labelledby="oe-h">
      <form onSubmit={submit} style={{ display: 'contents' }}>
        <div className="panel-head">
          <h2 id="oe-h" className="sr-only">Order ticket</h2>
          <Tabs label="Side" value={side} onChange={setSide} items={[{ id: 'buy', label: `Buy ${code}` }, { id: 'sell', label: `Sell ${code}` }]} />
          <span className="num muted" style={{ fontSize: 12 }}>Held {int(held)}</span>
        </div>
        <div className="panel-body scroll" style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
          <div className="seg">
            <Tabs label="Order type" value={type} onChange={setType} items={[{ id: 'market', label: 'Market' }, { id: 'limit', label: 'Limit' }]} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="field">
              <label htmlFor="oe-qty">Quantity, shares</label>
              <input id="oe-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ''))} />
              <div className="quick" aria-label="Quick quantities">
                {[10, 50, 100].map((n) => <button type="button" key={n} onClick={() => setQty(String(n))}>{n}</button>)}
                <button type="button" onClick={() => setQty(String(Math.max(0, maxQty)))} title={side === 'buy' ? 'All the cash allows' : 'All shares held'}>Max</button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="oe-px">{type === 'market' ? (live ? 'At the last trade' : `At the ${side === 'buy' ? 'ask' : 'bid'}`) : 'Limit price'}</label>
              <div className="pre">
                <i>{u.ccy === 'INR' ? '₹' : '$'}</i>
                <input id="oe-px" inputMode="decimal" disabled={type === 'market'} value={type === 'market' ? touch.toFixed(2) : limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ''))} />
              </div>
            </div>
          </div>

          {side === 'buy' && (
            <div className="risk-box">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field">
                  <label htmlFor="oe-stop">Stop, a close below</label>
                  <div className="pre">
                    <i>{u.ccy === 'INR' ? '₹' : '$'}</i>
                    <input id="oe-stop" inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value.replace(/[^0-9.]/g, ''))} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="oe-risk">Risk per trade</label>
                  <div className="pre">
                    <i>%</i>
                    <input id="oe-risk" inputMode="decimal" value={risk ?? (st.limits.riskPerTrade * 100).toString()} onChange={(e) => setRisk(e.target.value.replace(/[^0-9.]/g, ''))} />
                  </div>
                </div>
              </div>
              <div className="num" style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
                <span className="muted">
                  {sized.shares > 0 ? <>Risking {money(sized.budget, { ccy: u.ccy, digits: 0 })} at {P(sized.perShare)} a share sizes to </> : 'Set a stop below the entry to size by risk. '}
                </span>
                {sized.shares > 0 && <button type="button" className="linkbtn" onClick={() => setQty(String(sized.shares))}>Use {int(sized.shares)} shares</button>}
              </div>
            </div>
          )}

          <div className="num" style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr auto', rowGap: 4 }}>
            <span className="muted">Estimated {side === 'buy' ? 'cost' : 'proceeds'}</span><span>{money(est, { ccy: u.ccy })}</span>
            {u.market === 'IN' && <><span className="muted" title="Delivery: STT, stamp duty on buys, NSE and SEBI fees, the DP charge on a day's first sale, GST. No brokerage.">Charges, delivery</span><span>{money(charges, { ccy: u.ccy })}</span></>}
            <span className="muted">{side === 'buy' ? `${u.ccy} cash after` : 'Shares after'}</span>
            <span>{side === 'buy' ? money(cash[u.ccy] - est - charges, { ccy: u.ccy }) : int(Math.max(0, held - q))}</span>
          </div>

          {checks.length > 0 && (
            <div className="gate">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="linkbtn" onClick={() => setShowGate((v) => !v)} aria-expanded={showGate}>
                  Pre-trade checks: {blocked.length ? `${blocked.length} blocking` : 'all pass'}
                </button>
                <button type="button" className="linkbtn" onClick={() => setShowLimits((v) => !v)} aria-expanded={showLimits}>Limits</button>
              </div>
              {showGate && (
                <ul className="checks" style={{ marginTop: 6 }}>
                  {checks.map((c) => <li key={c.id} className={c.ok ? 'ok' : c.blocking ? 'bad' : ''}>{c.text}</li>)}
                </ul>
              )}
              {showLimits && <Limits limits={st.limits} onChange={setLimits} />}
            </div>
          )}

          <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn primary" type="submit" disabled={!open || !q || blocked.length > 0}>
              {side === 'buy' ? 'Buy' : 'Sell'} {q ? int(q) : ''} {code}{type === 'limit' && px ? ` at ${P(px)}` : ''}
            </button>
            <span className={msg && !msg.ok ? 'error' : 'notice'} role="status" style={{ minWidth: 0 }}>
              {msg ? msg.message : !open ? `${u.exchange} is closed. Orders open at ${u.market === 'IN' ? '09:15 IST' : '09:30 ET'}.` : blocked.length ? `Blocked: ${blocked[0].text}` : 'Paper order. Nothing is sent to a broker.'}
            </span>
          </div>
        </div>
      </form>
    </section>
  );
}

/** The limits the gate enforces. Set once, in advance, not at the moment of the trade. */
function Limits({ limits, onChange }) {
  const row = (key, label, scale = 100, unit = '%') => (
    <div className="field" key={key}>
      <label htmlFor={`lim-${key}`}>{label}</label>
      <div className="pre">
        <i>{unit}</i>
        <input id={`lim-${key}`} inputMode="decimal" value={scale === 1 ? limits[key] : +(limits[key] * scale).toFixed(2)} onChange={(e) => { const v = Number(e.target.value); if (!Number.isNaN(v)) onChange({ [key]: scale === 1 ? Math.max(1, Math.round(v)) : v / scale }); }} />
      </div>
    </div>
  );
  return (
    <div className="limits">
      {row('riskPerTrade', 'Risk per trade, of account')}
      {row('maxPosition', 'One position, at most')}
      {row('maxSector', 'One sector, at most')}
      {row('dailyLoss', 'Stop buying after a day loss of')}
      {row('losingStreak', 'Cool off after losses in a row', 1, '#')}
      <label className="chk"><input type="checkbox" checked={limits.requireStop} onChange={(e) => onChange({ requireStop: e.target.checked })} /> A buy needs a stop</label>
      <p className="notice" style={{ gridColumn: '1 / -1', margin: 0 }}>Saved on this browser. {pct(limits.riskPerTrade, { sign: false })} of net liquidation is the risk budget the sizing uses.</p>
    </div>
  );
}
