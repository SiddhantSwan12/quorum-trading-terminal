import { useEffect } from 'react';
import { orderBook, market, setQuote } from '../data/market.js';
import { BY_SYMBOL } from '../data/universe.js';
import { useTerminal, prefillTicket } from '../data/store.js';
import { getQuote } from '../lib/api.js';
import { price, int, pct, hhmm } from '../lib/format.js';

/**
 * The top of the book: Yahoo's delayed best bid and ask with their sizes, refreshed every minute
 * for the selected symbol. Clicking the bid starts a buy limit there, the ask a sell limit.
 * In simulated mode a one-tick spread around the last trade stands in, and says so.
 */
export default function OrderBook({ className = '' }) {
  const st = useTerminal();
  const sym = st.selected;
  const u = BY_SYMBOL[sym];
  const live = market.mode === 'live';

  useEffect(() => {
    if (!live) return;
    let on = true;
    const pull = () => getQuote(sym).then((q) => on && setQuote(sym, q)).catch(() => {});
    pull();
    const id = setInterval(pull, 60_000);
    return () => { on = false; clearInterval(id); };
  }, [sym, live]);

  const b = orderBook(sym);
  const bid = b.bids[0];
  const ask = b.asks[0];
  const last = market.symbols[sym]?.last;
  const P = (v) => price(v, u.ccy);
  const asOf = b.asOf ? new Date(b.asOf) : null;

  return (
    <section className={`panel ${className}`} aria-labelledby="ob-h">
      <div className="panel-head">
        <h2 id="ob-h">Best bid and ask <span className="muted" style={{ fontWeight: 400 }}>{u.code ?? sym}</span></h2>
        <span className="num muted" style={{ fontSize: 12 }}>Spread <span style={{ color: 'var(--text)' }}>{P(b.spread)}</span> {last ? <span>{pct(b.spread / last, { sign: false })}</span> : null}</span>
      </div>
      <div className="panel-body" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div className="tob">
          <button type="button" className="tob-side" onClick={() => prefillTicket({ symbol: sym, side: 'buy', limit: bid.price })} title={`Buy limit at ${P(bid.price)}`}>
            <span className="label">Bid</span>
            <span className="num px-big">{P(bid.price)}</span>
            <span className="num muted">{bid.size != null ? `${int(bid.size)} shares` : 'size not given'}</span>
          </button>
          <button type="button" className="tob-side right" onClick={() => prefillTicket({ symbol: sym, side: 'sell', limit: ask.price })} title={`Sell limit at ${P(ask.price)}`}>
            <span className="label">Ask</span>
            <span className="num px-big">{P(ask.price)}</span>
            <span className="num muted">{ask.size != null ? `${int(ask.size)} shares` : 'size not given'}</span>
          </button>
        </div>
        <div className="kv num" style={{ marginTop: 12 }}>
          <span className="k">Mid</span><span className="v">{P(b.mid)}</span>
          <span className="k">Last trade</span><span className="v">{last ? P(last) : '—'}</span>
          <span className="k">Last against mid</span><span className="v">{last ? pct(last / b.mid - 1) : '—'}</span>
        </div>
        <p className="notice" style={{ marginTop: 10 }}>
          {b.real
            ? `Yahoo Finance, delayed${asOf ? `, read ${hhmm(asOf.getHours() * 60 + asOf.getMinutes())}` : ''}. Depth beyond the top level is not available from a free source. Click a side to set a limit there.`
            : live ? 'Yahoo gives no bid or ask for this symbol right now; a one-tick spread around the last trade stands in.' : 'Simulated: a one-tick spread around the last trade. Start the server for the real quote.'}
        </p>
      </div>
    </section>
  );
}
