// Conditions and the fired inbox are durable on the bridge. The browser polls
// their state; it never supplies simulated prices to the persistent monitor.
import { useEffect, useMemo, useState } from 'react';
import { useTerminal, addAlert, removeAlert, select, allFills, syncPersistentAlerts } from '../data/store.js';
import { UNIVERSE, BY_SYMBOL } from '../data/universe.js';
import { market, quote } from '../data/market.js';
import { snapshot } from '../data/account.js';
import { useFundamentals } from '../components/Fundamentals.jsx';
import { price, pct, longDate, shortDate, hhmm } from '../lib/format.js';

const KINDS = [
  { id: 'above', label: 'Price goes above' },
  { id: 'below', label: 'Price goes below' },
  { id: 'results', label: 'Results are due (3 days before)' },
  { id: 'rating', label: 'Agents change their rating' },
];

function describe(a) {
  const u = BY_SYMBOL[a.symbol];
  const code = u?.code ?? a.symbol;
  if (a.kind === 'above') return `${code} above ${price(a.value, u?.ccy)}`;
  if (a.kind === 'below') return `${code} below ${price(a.value, u?.ccy)}`;
  if (a.kind === 'results') return `${code} results on ${a.value ? longDate(a.value) : 'a date not yet known'}`;
  return `${code} rating changes from ${a.value ?? 'none'}`;
}

function ResultsDate({ symbol, onDate }) {
  const r = useFundamentals(symbol, true);
  const d = r.data?.calendar?.earningsDate?.slice(0, 10) ?? null;
  useEffect(() => { onDate(d); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span className="notice">{r.loading ? 'Looking up the results date…' : d ? `Next results ${longDate(d)}` : 'Yahoo has no results date for this company yet.'}</span>;
}

/** Results dates for every held position, from the fundamentals calendar. */
function HeldRow({ p }) {
  const r = useFundamentals(p.symbol, true);
  const d = r.data?.calendar?.earningsDate?.slice(0, 10) ?? null;
  const days = d ? Math.round((Date.parse(d) - Date.parse(new Date().toISOString().slice(0, 10))) / 86400000) : null;
  return (
    <tr className="link" onClick={() => { select(p.symbol); location.hash = `#/symbol/${p.symbol}`; }}>
      <td><span className="sym">{p.code}</span><span className="xch">{BY_SYMBOL[p.symbol]?.exchange}</span></td>
      <td className="num">{d ? shortDate(d) : <span className="muted">{r.loading ? '…' : '—'}</span>}</td>
      <td className={`num ${days != null && days <= 7 && days >= 0 ? 'neg' : ''}`}>{days == null ? <span className="muted">—</span> : days < 0 ? `${-days} days ago` : days === 0 ? 'today' : `in ${days} days`}</td>
      <td className="num">{pct(p.weight, { sign: false, digits: 1 })}</td>
    </tr>
  );
}

export default function Alerts({ symbol: prefill }) {
  const st = useTerminal();
  const live = st.server.checked && st.server.feed;
  const known = UNIVERSE.filter((u) => market.symbols[u.symbol]);
  const [symbol, setSymbol] = useState(prefill && BY_SYMBOL[prefill] ? prefill : st.selected);
  const [kind, setKind] = useState('above');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [resultsDate, setResultsDate] = useState(null);
  const monitor = st.alertMonitor;
  useEffect(() => { if (prefill && BY_SYMBOL[prefill]) setSymbol(prefill); }, [prefill]);
  const u = BY_SYMBOL[symbol];
  const q = market.symbols[symbol] ? quote(symbol) : null;
  useEffect(() => { if (q && (kind === 'above' || kind === 'below')) setValue(q.last.toFixed(2)); }, [symbol, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const acct = useMemo(() => snapshot(allFills()), [st.version, market.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = st.alerts.filter((a) => !a.firedAt);
  const fired = [...st.alertLog].reverse();

  function submit(e) {
    e.preventDefault();
    if (!u) return;
    if (kind === 'above' || kind === 'below') {
      const v = Number(value);
      if (!(v > 0)) return;
      addAlert({ symbol, kind, value: v, note });
    } else if (kind === 'results') {
      if (!resultsDate) return;
      addAlert({ symbol, kind, value: resultsDate, note });
    } else {
      addAlert({ symbol, kind, value: st.runs[symbol]?.rating ?? null, note });
    }
    setNote('');
  }
  const canAdd = u && (kind === 'rating' || (kind === 'results' ? !!resultsDate : Number(value) > 0));

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Alerts</h1>
          <p className="sub">
            {active.length ? `${active.length} waiting` : 'Nothing waiting'}; {fired.length ? `${fired.length} fired so far` : 'none fired yet'}. Conditions and history are saved on the backend, which monitors them even after you close the browser.
          </p>
        </div>
        <button className="btn small" type="button" disabled={monitor.syncing} onClick={syncPersistentAlerts}>{monitor.syncing ? 'Syncing…' : 'Refresh alerts'}</button>
      </div>

      <div className="panel" style={{ marginBottom: 'var(--gap)' }} role="status" aria-live="polite">
        <div className="panel-body">
          <strong style={{ fontWeight: 500 }}>{monitor.connected && monitor.running ? 'Backend monitoring is running' : monitor.syncing ? 'Connecting to the alert monitor…' : 'Backend monitoring is unavailable'}</strong>
          <p className="notice" style={{ margin: '6px 0 0', lineHeight: 1.6 }}>
            {monitor.connected && monitor.running ? `Monitoring passes use delayed Yahoo quotes and completed agent ratings, with at least ${monitor.intervalSeconds ?? 60} seconds between passes and requests paced by company. ` : 'New alerts are queued in this browser until the backend reconnects. '}
            Keep the backend process running; monitoring pauses when it stops and resumes after restart. History stays saved. Price alerts wait for trades no older than 30 minutes.
            {monitor.lastCycle ? ` Last cycle: ${new Date(monitor.lastCycle).toLocaleString()}.` : ''}
          </p>
          {monitor.error && <p className="error" style={{ margin: '6px 0 0' }}>{monitor.error}</p>}
          {monitor.lastError && <p className="error" style={{ margin: '6px 0 0' }}>{monitor.lastError}{monitor.lastErrorAt ? ` (${new Date(monitor.lastErrorAt).toLocaleString()})` : ''}</p>}
        </div>
      </div>

      <div className="al-grid">
        <section className="panel" aria-labelledby="na-h">
          <div className="panel-head"><h2 id="na-h">New alert</h2></div>
          <form className="panel-body" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="field">
              <label htmlFor="al-sym">Company</label>
              <select id="al-sym" className="select" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                {known.map((k) => <option key={k.symbol} value={k.symbol}>{k.code ?? k.symbol} · {k.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="al-kind">When</label>
              <select id="al-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
                {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </div>
            {(kind === 'above' || kind === 'below') && (
              <div className="field">
                <label htmlFor="al-val">Level{q ? <span className="xch">last {price(q.last, u.ccy)}</span> : null}</label>
                <div className="pre"><i>{u?.ccy === 'INR' ? '₹' : '$'}</i><input id="al-val" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
              </div>
            )}
            {kind === 'results' && (live ? <ResultsDate symbol={symbol} onDate={setResultsDate} /> : <span className="notice">Results dates need the server.</span>)}
            {kind === 'rating' && <span className="notice">Fires when a finished TradingAgents run rates {u?.code ?? symbol} differently from {st.runs[symbol]?.rating ?? 'the current absence of a rating'}.</span>}
            <div className="field">
              <label htmlFor="al-note">Note to yourself</label>
              <input id="al-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. add the second tranche here" style={{ fontFamily: 'var(--font)' }} />
            </div>
            <button className="btn primary" type="submit" disabled={!canAdd}>{monitor.connected ? 'Save alert' : 'Queue alert'}</button>
          </form>
        </section>

        <div style={{ display: 'grid', gap: 'var(--gap)' }}>
          <section className="panel" aria-labelledby="wa-h">
            <div className="panel-head"><h2 id="wa-h">Waiting</h2><span className="num muted" style={{ fontSize: 12 }}>{active.length}</span></div>
            {active.length ? (
              <div className="scroll"><table className="tbl">
                <thead><tr><th>Alert</th><th className="r">Last checked quote</th><th className="r">Away</th><th>Monitoring</th><th>Note</th><th /></tr></thead>
                <tbody>
                  {active.map((a) => {
                    const uu = BY_SYMBOL[a.symbol];
                    const last = a.observed?.price;
                    const away = (a.kind === 'above' || a.kind === 'below') && last ? a.value / last - 1 : null;
                    return (
                      <tr key={a.id}>
                        <td>{describe(a)}</td>
                        <td className="num">{last ? price(last, uu?.ccy) : <span className="muted">—</span>}</td>
                        <td className="num muted">{away == null ? '—' : pct(away)}</td>
                        <td style={{ whiteSpace: 'normal', minWidth: 180 }}><span className={a.error ? 'error' : 'notice'}>{a.syncPending ? 'Queued for backend' : a.error ? a.error : monitor.connected && monitor.running ? 'Saved on backend' : 'Saved; monitor offline'}</span>{a.checkedAt && <div className="subline">Checked {new Date(a.checkedAt).toLocaleTimeString()}</div>}</td>
                        <td className="muted" style={{ whiteSpace: 'normal', minWidth: 120 }}>{a.note || '—'}</td>
                        <td className="r"><button className="linkbtn" onClick={() => removeAlert(a.id)}>Remove</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            ) : <div className="panel-body"><div className="empty">No alerts waiting. Set one on the left, or from a company page.</div></div>}
          </section>

          <section className="panel" aria-labelledby="rd-h">
            <div className="panel-head"><h2 id="rd-h">Results dates for what you hold</h2><span className="notice">{live ? 'From the fundamentals calendar' : 'Needs the server'}</span></div>
            {live && acct.positions.length ? (
              <div className="scroll"><table className="tbl">
                <thead><tr><th>Position</th><th className="r">Next results</th><th className="r">When</th><th className="r">Weight</th></tr></thead>
                <tbody>{acct.positions.map((p) => <HeldRow key={p.symbol} p={p} />)}</tbody>
              </table></div>
            ) : <div className="panel-body"><div className="empty">{live ? 'No positions.' : 'Start server/app.py to see when each holding reports.'}</div></div>}
          </section>

          <section className="panel" aria-labelledby="fi-h">
            <div className="panel-head"><h2 id="fi-h">Fired</h2><span className="num muted" style={{ fontSize: 12 }}>{fired.length}</span></div>
            {fired.length ? (
              <div className="scroll"><table className="tbl">
                <thead><tr><th>When</th><th>What happened</th></tr></thead>
                <tbody>
                  {fired.slice(0, 30).map((f, i) => (
                    <tr key={f.id + i}>
                      <td className="num muted">{shortDate(f.at.slice(0, 10))} {hhmm(new Date(f.at).getHours() * 60 + new Date(f.at).getMinutes())}</td>
                      <td className="wrap">{f.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : <div className="panel-body"><div className="empty">Nothing has fired yet.</div></div>}
          </section>
        </div>
      </div>
    </>
  );
}
