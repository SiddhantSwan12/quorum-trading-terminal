// The journal: every closed trade with its realised result and a note, every open position with
// its thesis, and a weekly review computed from the fills. Nothing here is typed in twice: the
// figures come from the same replay that prices the account.
import { useMemo, useState } from 'react';
import Tabs from '../components/Tabs.jsx';
import { useTerminal, allFills, setNote, select } from '../data/store.js';
import { replay, snapshot } from '../data/account.js';
import { market, toUSD } from '../data/market.js';
import { BY_SYMBOL } from '../data/universe.js';
import { money, pct, int, shortDate, longDate, price, tone } from '../lib/format.js';

/** Monday of the week a date falls in. */
function weekStart(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

function digest(trades) {
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const pnlUSD = trades.reduce((a, t) => a + t.pnlUSD, 0);
  const avgWin = wins.length ? wins.reduce((a, t) => a + t.pnlUSD, 0) / wins.length : null;
  const avgLoss = losses.length ? losses.reduce((a, t) => a + t.pnlUSD, 0) / losses.length : null;
  const best = trades.length ? trades.reduce((a, t) => (t.pnlUSD > a.pnlUSD ? t : a)) : null;
  const worst = trades.length ? trades.reduce((a, t) => (t.pnlUSD < a.pnlUSD ? t : a)) : null;
  return { count: trades.length, wins: wins.length, winRate: trades.length ? wins.length / trades.length : null, pnlUSD, avgWin, avgLoss, best, worst, expectancy: trades.length ? pnlUSD / trades.length : null };
}

function NoteBox({ k, field, placeholder }) {
  const st = useTerminal();
  const v = st.notes[k]?.[field] ?? '';
  const [draft, setDraft] = useState(null);
  return (
    <textarea
      className="note"
      placeholder={placeholder}
      value={draft ?? v}
      rows={1}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft != null && draft !== v) setNote(k, { [field]: draft }); setDraft(null); }}
      aria-label={placeholder}
    />
  );
}

export default function Journal() {
  const st = useTerminal();
  const fills = allFills();
  const { closed } = useMemo(() => replay(fills), [fills.length, market.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const acct = useMemo(() => snapshot(fills), [fills.length, market.version, market.fx.USDINR]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState('closed');

  const today = market.sessions.US.date;
  const thisWeek = weekStart(today);
  const trades = [...closed].reverse();
  const week = digest(closed.filter((t) => weekStart(t.date) === thisWeek));
  const all = digest(closed);
  // One row per week, newest first.
  const weeks = useMemo(() => {
    const m = new Map();
    for (const t of closed) { const w = weekStart(t.date); (m.get(w) ?? m.set(w, []).get(w)).push(t); }
    return [...m.entries()].map(([w, ts]) => ({ week: w, ...digest(ts) })).sort((a, b) => b.week.localeCompare(a.week));
  }, [closed]);
  const lessons = Object.entries(st.notes).filter(([, n]) => n.lesson).sort((a, b) => (b[1].updated ?? '').localeCompare(a[1].updated ?? '')).slice(0, 8);

  const finding = week.count
    ? `This week: ${week.count} closed trade${week.count > 1 ? 's' : ''}, ${pct(week.winRate, { sign: false, digits: 0 })} won, ${money(week.pnlUSD, { sign: true })} realised.`
    : `No trades closed this week (from ${longDate(thisWeek)}). ${all.count} closed since the account opened, ${money(all.pnlUSD, { sign: true })} realised.`;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Journal</h1>
          <p className="sub">{finding}</p>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="label">Realised, since open</div><div className={`value lead num ${tone(all.pnlUSD)}`}>{money(all.pnlUSD, { sign: true })}</div></div>
          <div className="kpi"><div className="label">Win rate</div><div className="value num">{pct(all.winRate, { sign: false, digits: 0 })}<span className="sfx">{all.wins} of {all.count}</span></div></div>
          <div className="kpi"><div className="label">Avg win / avg loss</div><div className="value num">{all.avgWin == null ? '—' : money(all.avgWin, { digits: 0 })}<span className="sfx">{all.avgLoss == null ? '—' : money(all.avgLoss, { digits: 0 })}</span></div></div>
          <div className="kpi hide-sm"><div className="label">Per trade</div><div className={`value num ${tone(all.expectancy)}`}>{all.expectancy == null ? '—' : money(all.expectancy, { sign: true, digits: 0 })}</div></div>
        </div>
      </div>

      <div className="jn-grid">
        <section className="panel" aria-label="Trades">
          <div className="panel-head">
            <Tabs label="Journal views" value={tab} onChange={setTab} items={[{ id: 'closed', label: 'Closed trades', count: closed.length }, { id: 'open', label: 'Open positions', count: acct.positions.length }]} />
            <span className="notice">Notes save when you click away.</span>
          </div>
          {tab === 'closed' && (
            trades.length ? (
              <div className="scroll">
                <table className="tbl tall">
                  <thead><tr><th>Closed</th><th>Company</th><th className="r">Qty</th><th className="r">In → out</th><th className="r">Result</th><th className="r hide-sm">Held</th><th>What I learned</th></tr></thead>
                  <tbody>
                    {trades.map((t) => {
                      const u = BY_SYMBOL[t.symbol];
                      const held = Math.max(0, Math.round((Date.parse(t.date) - Date.parse(t.opened)) / 86400000));
                      return (
                        <tr key={t.id}>
                          <td className="num muted">{shortDate(t.date)}</td>
                          <td><a href={`#/symbol/${t.symbol}`} className="sym" onClick={() => select(t.symbol)}>{u?.code ?? t.symbol}</a><span className="xch">{u?.exchange}</span>{t.sample && <span className="xch">sample</span>}</td>
                          <td className="num">{int(t.qty)}</td>
                          <td className="num muted">{price(t.avg, t.ccy)} → {price(t.price, t.ccy)}</td>
                          <td className={`num ${tone(t.pnl)}`}>{money(t.pnl, { sign: true, ccy: t.ccy })}<div className="subline">{pct(t.pnlPct)}</div></td>
                          <td className="num muted hide-sm">{held} d</td>
                          <td className="wrap"><NoteBox k={t.id} field="lesson" placeholder="What did this trade teach you?" /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <div className="panel-body"><div className="empty">No closed trades yet. Sales appear here with their result.</div></div>
          )}
          {tab === 'open' && (
            acct.positions.length ? (
              <div className="scroll">
                <table className="tbl tall">
                  <thead><tr><th>Company</th><th className="r">Qty</th><th className="r">Avg cost</th><th className="r">Unrealised</th><th>Thesis, and what would make you sell</th></tr></thead>
                  <tbody>
                    {acct.positions.map((p) => (
                      <tr key={p.symbol}>
                        <td><a href={`#/symbol/${p.symbol}`} className="sym" onClick={() => select(p.symbol)}>{p.code}</a><span className="xch">{BY_SYMBOL[p.symbol]?.exchange}</span></td>
                        <td className="num">{int(p.qty)}</td>
                        <td className="num muted">{price(p.avg, p.ccy)}</td>
                        <td className={`num ${tone(p.unreal)}`}>{money(p.unreal, { sign: true, ccy: p.ccy })}<div className="subline">{pct(p.unrealPct)}</div></td>
                        <td className="wrap"><NoteBox k={`pos:${p.symbol}`} field="thesis" placeholder="Why you own it, and the exit" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="panel-body"><div className="empty">No open positions.</div></div>
          )}
        </section>

        <div style={{ display: 'grid', gap: 'var(--gap)' }}>
          <section className="panel" aria-labelledby="wk-h">
            <div className="panel-head"><h2 id="wk-h">Weekly review</h2><span className="notice">Realised, in USD</span></div>
            {weeks.length ? (
              <table className="tbl">
                <thead><tr><th>Week of</th><th className="r">Trades</th><th className="r">Won</th><th className="r">P&amp;L</th></tr></thead>
                <tbody>
                  {weeks.slice(0, 10).map((w) => (
                    <tr key={w.week}>
                      <td className="num">{shortDate(w.week)}{w.week === thisWeek && <span className="xch">this week</span>}</td>
                      <td className="num">{w.count}</td>
                      <td className="num muted">{pct(w.winRate, { sign: false, digits: 0 })}</td>
                      <td className={`num ${tone(w.pnlUSD)}`}>{money(w.pnlUSD, { sign: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="panel-body"><div className="empty">The review fills in as trades close.</div></div>}
          </section>

          <section className="panel" aria-labelledby="bw-h">
            <div className="panel-head"><h2 id="bw-h">Best and worst</h2><span className="notice">Since open</span></div>
            <div className="panel-body kv num">
              <span className="k">Best trade</span><span className="v">{all.best ? <>{BY_SYMBOL[all.best.symbol]?.code ?? all.best.symbol}<span className="pos">{money(all.best.pnlUSD, { sign: true })}</span></> : <span className="muted">—</span>}</span>
              <span className="k">Worst trade</span><span className="v">{all.worst ? <>{BY_SYMBOL[all.worst.symbol]?.code ?? all.worst.symbol}<span className="neg">{money(all.worst.pnlUSD, { sign: true })}</span></> : <span className="muted">—</span>}</span>
              <span className="k">Unrealised, open positions</span><span className={`v ${tone(acct.unrealTotal)}`}>{money(acct.unrealTotal, { sign: true })}</span>
              <span className="k">Open positions</span><span className="v">{acct.positions.length}</span>
            </div>
          </section>

          <section className="panel" aria-labelledby="ls-h">
            <div className="panel-head"><h2 id="ls-h">Lessons</h2></div>
            {lessons.length ? (
              <ul className="checks" style={{ padding: '8px 16px 12px' }}>
                {lessons.map(([k, n]) => <li key={k}>{n.lesson}<div className="subline">{shortDate(n.updated.slice(0, 10))}</div></li>)}
              </ul>
            ) : <div className="panel-body"><div className="empty">Write what a trade taught you in the table; the latest lessons collect here.</div></div>}
          </section>
        </div>
      </div>
    </>
  );
}
