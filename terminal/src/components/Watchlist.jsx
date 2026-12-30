import Tabs from './Tabs.jsx';
import Px from './Px.jsx';
import { quote, market } from '../data/market.js';
import { WATCHLIST, MARKETS } from '../data/universe.js';
import { useTerminal, select, setWatchMarket } from '../data/store.js';
import { price, chg, pct, vol, tone } from '../lib/format.js';

/** The overview's watchlist: one market at a time. Symbol, last, change, % change, volume. */
export default function Watchlist({ className = '' }) {
  const st = useTerminal();
  const mk = st.watchMarket;
  // The built-in list for the market, then what the trader added, dropping anything the feed has not loaded.
  const list = [...WATCHLIST[mk], ...(st.watch?.[mk] ?? []).filter((s) => !WATCHLIST[mk].includes(s))].filter((s) => market.symbols[s]);
  return (
    <section className={`panel ${className}`} aria-label="Watchlist">
      <div className="panel-head">
        <h2>Watchlist</h2>
        <Tabs label="Market" value={mk} onChange={setWatchMarket} items={Object.values(MARKETS).map((m) => ({ id: m.id, label: m.id === 'US' ? 'US' : 'India' }))} />
      </div>
      <div className="scroll" style={{ flex: 1 }}>
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Symbol</th>
              <th className="r">Last</th>
              <th className="r watch-change">Chg</th>
              <th className="r">% Chg</th>
              <th className="r">Volume</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => {
              const q = quote(s);
              const sel = st.selected === s;
              return (
                <tr key={s} className="link" onClick={() => select(s)} aria-selected={sel}>
                  <td>
                    <button type="button" className={`sym ${sel ? 'sel' : ''}`} onClick={() => select(s)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>
                      {q.code}
                    </button>
                  </td>
                  <td className="num"><Px value={q.last} dir={q.dir}>{price(q.last, q.ccy)}</Px></td>
                  <td className="num watch-change">{chg(q.change)}</td>
                  <td className={`num ${tone(q.changePct)}`}>{pct(q.changePct)}</td>
                  <td className="num muted">{vol(q.volume)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <a className="watch-footer" href="#/watchlist">Explore all symbols <span aria-hidden="true">↗</span></a>
    </section>
  );
}
