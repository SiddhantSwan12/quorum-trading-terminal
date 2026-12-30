import { useMemo, useState } from 'react';
import Tabs from '../components/Tabs.jsx';
import Px from '../components/Px.jsx';
import { UNIVERSE, MARKETS } from '../data/universe.js';
import { quote, stats, market } from '../data/market.js';
import { useTerminal, allFills, select } from '../data/store.js';
import { replay } from '../data/account.js';
import { go } from '../lib/router.js';
import { price, chg, pct, vol, int, shortDate, tone, num } from '../lib/format.js';

const COLS = [
  { id: 'symbol', label: 'Symbol', get: (r) => r.code, text: true },
  { id: 'last', label: 'Last', get: (r) => r.last },
  { id: 'change', label: 'Chg', get: (r) => r.change },
  { id: 'changePct', label: '% Chg', get: (r) => r.changePct },
  { id: 'volume', label: 'Volume', get: (r) => r.volume },
  { id: 'relVol', label: 'Vs 30-day avg', get: (r) => r.relVol, hide: true },
  { id: 'range', label: 'Day range', get: (r) => r.low, hide: true },
  { id: 'pos52', label: 'In 52-wk range', get: (r) => r.pos52, hide: true },
  { id: 'held', label: 'Held', get: (r) => r.held },
  { id: 'rating', label: 'Agent rating', get: (r) => r.ratingRank, hide: true },
];
const RANK = { Buy: 0, Overweight: 1, Hold: 2, Underweight: 3, Sell: 4 };

export default function WatchlistScreen() {
  const st = useTerminal();
  const [filter, setFilter] = useState(st.watchMarket ?? 'all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ id: 'changePct', dir: -1 });

  const { pos } = replay(allFills());
  const rows = UNIVERSE.filter((u) => market.symbols[u.symbol]).map((u) => {
    const qt = quote(u.symbol);
    const s = stats(u.symbol);
    const run = st.runs[u.symbol];
    return {
      ...qt,
      sector: u.sector,
      exchange: u.exchange,
      listed: u.listed,
      relVol: qt.volume / s.avgVol,
      pos52: (qt.last - s.low52) / (s.high52 - s.low52),
      held: pos[u.symbol]?.qty ?? 0,
      run,
      ratingRank: run?.rating ? RANK[run.rating] ?? 9 : 10,
    };
  });
  const counts = {
    all: rows.length,
    US: rows.filter((r) => r.market === 'US').length,
    IN: rows.filter((r) => r.market === 'IN').length,
    held: rows.filter((r) => r.held > 0).length,
    rated: rows.filter((r) => r.run?.rating).length,
  };
  const needle = q.trim().toUpperCase();
  const view = useMemo(() => {
    const col = COLS.find((c) => c.id === sort.id);
    return rows
      .filter((r) => (filter === 'held' ? r.held > 0 : filter === 'rated' ? !!r.run?.rating : filter === 'all' ? true : r.market === filter))
      .filter((r) => !needle || r.code.includes(needle) || r.name.toUpperCase().includes(needle) || r.sector.toUpperCase().includes(needle) || r.exchange.toUpperCase().includes(needle))
      .sort((a, b) => {
        const x = col.get(a);
        const y = col.get(b);
        return (col.text ? String(x).localeCompare(String(y)) : x - y) * sort.dir;
      });
  }, [rows, filter, needle, sort]);

  const scope = filter === 'US' || filter === 'IN' ? rows.filter((r) => r.market === filter) : rows;
  const up = scope.filter((r) => r.change > 0).length;
  const down = scope.filter((r) => r.change < 0).length;
  const mover = [...scope].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))[0];

  const head = (c) => (
    <th key={c.id} className={`${c.text ? '' : 'r'} ${c.hide ? 'hide-sm' : ''}`} aria-sort={sort.id === c.id ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => setSort((s) => ({ id: c.id, dir: s.id === c.id ? -s.dir : c.text ? 1 : -1 }))}
        style={{ background: 'none', border: 0, padding: 0, color: sort.id === c.id ? 'var(--text)' : 'inherit', cursor: 'pointer', font: 'inherit' }}
      >
        {c.label}{sort.id === c.id ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Watchlist</h1>
          <p className="sub">
            {up} of {scope.length} up since the prior close, {down} down. Largest move: {mover.code} {pct(mover.changePct)}.
          </p>
        </div>
        <div className="field" style={{ width: 300 }}>
          <label htmlFor="wl-q" className="sr-only">Filter symbols</label>
          <input id="wl-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by symbol, name, sector or exchange" style={{ fontFamily: 'var(--font)' }} />
        </div>
      </div>

      <section className="panel" aria-label="Symbols">
        <div className="panel-head">
          <Tabs
            label="Filter"
            value={filter}
            onChange={setFilter}
            items={[
              { id: 'all', label: 'All', count: counts.all },
              { id: 'US', label: MARKETS.US.name, count: counts.US },
              { id: 'IN', label: MARKETS.IN.name, count: counts.IN },
              { id: 'held', label: 'Held', count: counts.held },
              { id: 'rated', label: 'Rated by agents', count: counts.rated },
            ]}
          />
          <span className="num muted" style={{ fontSize: 12 }}>{view.length ? `1–${view.length} of ${view.length}` : '0 of 0'}</span>
        </div>
        <div className="scroll">
          <table className="tbl two">
            <thead>
              <tr>
                {head(COLS[0])}
                <th className="hide-sm">Exchange</th>
                {COLS.slice(1).map(head)}
              </tr>
            </thead>
            <tbody>
              {view.map((r) => (
                <tr key={r.symbol} className="link" onClick={() => { select(r.symbol); go(`/symbol/${r.symbol}`); }} aria-selected={st.selected === r.symbol}>
                  <td>
                    <a href={`#/symbol/${r.symbol}`} onClick={() => select(r.symbol)} className={`sym ${st.selected === r.symbol ? 'sel' : ''}`}>{r.code}</a>
                    <div className="subline" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
                  </td>
                  <td className="hide-sm">
                    <span>{r.exchange}{r.listed !== r.exchange && <span className="xch">also {r.listed.replace(r.exchange, '').replace(/^[,\s]+|[,\s]+$/g, '')}</span>}</span>
                    <div className="subline">{r.sector}</div>
                  </td>
                  <td className="num"><Px value={r.last} dir={r.dir}>{price(r.last, r.ccy)}</Px></td>
                  <td className="num">{chg(r.change)}</td>
                  <td className={`num ${tone(r.changePct)}`}>{pct(r.changePct)}</td>
                  <td className="num">{vol(r.volume)}</td>
                  <td className="num muted hide-sm">{num(r.relVol, 2)}×</td>
                  <td className="num muted hide-sm">{price(r.low, r.ccy)} – {price(r.high, r.ccy)}</td>
                  <td className="num hide-sm"><RangeMark value={r.pos52} /></td>
                  <td className="num">{r.held ? int(r.held) : <span className="muted">—</span>}</td>
                  <td className="r hide-sm">
                    {r.run?.rating ? (
                      <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                        <span className="pill neutral">{r.run.rating}</span>
                        <span className="num muted" style={{ fontSize: 12 }}>{shortDate(r.run.date)}{r.run.sample ? ', sample' : ''}</span>
                      </span>
                    ) : <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
              {!view.length && (
                <tr><td colSpan={11} style={{ padding: 16 }}><div className="empty">No symbol matches “{q}” in this view.</div></td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** Where the last trade sits between the 52-week low and high: a 2px grey track and an ink tick. */
function RangeMark({ value }) {
  const v = Math.min(1, Math.max(0, value));
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span style={{ position: 'relative', width: 72, height: 10, display: 'inline-block' }} aria-hidden="true">
        <span style={{ position: 'absolute', left: 0, right: 0, top: 4, height: 2, background: 'var(--raised)' }} />
        <span style={{ position: 'absolute', left: `calc(${v * 100}% - 1px)`, top: 0, width: 2, height: 10, background: 'var(--text)' }} />
      </span>
      <span className="muted" style={{ width: 34, textAlign: 'right' }}>{Math.round(v * 100)}%</span>
    </span>
  );
}
