import { useEffect, useRef, useState } from 'react';
import Tabs from '../components/Tabs.jsx';
import Px from '../components/Px.jsx';
import PriceChart from '../components/PriceChart.jsx';
import Markdown from '../components/Markdown.jsx';
import Fundamentals from '../components/Fundamentals.jsx';
import Documents from '../components/Documents.jsx';
import { documentFile } from '../lib/documents-client.js';
import { useForecast } from '../data/forecast.js';
import { useTerminal, allFills, select, setRun, getState, toggleWatch } from '../data/store.js';
import { quote, stats, market, localNow } from '../data/market.js';
import { snapshot } from '../data/account.js';
import { BY_SYMBOL, MARKETS, WATCHLIST } from '../data/universe.js';
import { STAGES, STAGE_LIST, RATINGS, fromAgentState } from '../data/agents.js';
import { isLive, openSymbol } from '../data/live.js';
import { startRun, getRun, getLatestRun } from '../lib/api.js';
import { go } from '../lib/router.js';
import { price, chg, pct, money, vol, int, longDate, shortDate, tone, hhmm } from '../lib/format.js';
import { sma, rsi, macd, atr } from '../lib/indicators.js';

function stageState(run, key) {
  if (!run) return 'waiting';
  if (run.reports?.[key]) return 'done';
  if (run.status === 'running') {
    const firstOpen = STAGE_LIST.find((s) => !run.reports?.[s.key]);
    const me = STAGE_LIST.find((s) => s.key === key);
    return firstOpen?.key === key || (firstOpen?.group === 'Analysts' && me.group === 'Analysts') ? 'running' : 'waiting';
  }
  if (run.status === 'error') return 'failed';
  return 'waiting';
}
const STATE_TEXT = { done: 'Done', running: 'Working', waiting: 'Waiting', failed: 'Stopped' };

function useRunPoller(symbol) {
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return function poll(id) {
    const step = async () => {
      try {
        const r = await getRun(id);
        setRun(symbol, toRun(symbol, r));
        if (r.status === 'running') timer.current = setTimeout(step, 2000);
      } catch (e) {
        setRun(symbol, { ...getState().runs[symbol], status: 'error', error: e.message });
      }
    };
    step();
  };
}

/** Plain-text opening of a report: the first real paragraph, trimmed at a sentence. */
function excerpt(text, max = 300) {
  if (!text) return '';
  const paras = String(text).replace(/\r/g, '').split(/\n\s*\n/)
    .map((p) => p.replace(/^#+\s*/gm, '').replace(/[*`_>|]/g, '').replace(/\s+/g, ' ').replace(/^(executive summary|summary|decision|verdict|recommendation)\s*[:\-–—]\s*/i, '').trim())
    .filter((p) => p.length > 40 && !/^final transaction proposal/i.test(p));
  const p = paras[0] ?? '';
  if (p.length <= max) return p;
  const cut = p.slice(0, max);
  const at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '));
  return `${cut.slice(0, at > max - 120 ? at + 1 : max).trim()}…`;
}

function toRun(symbol, r) {
  return {
    id: r.id, symbol, date: r.date, status: r.status, sample: false, model: r.model, usage: r.usage,
    rating: r.rating && r.rating !== 'REVIEW' ? r.rating : r.status === 'done' ? 'Review' : null,
    reports: r.state ? fromAgentState(r.state) : {}, error: r.error, sources: r.sources ?? [], documentIds: r.documentIds ?? [],
  };
}

/** The verdict: what the agents concluded, first under the title. Runs start here too. */
function Verdict({ symbol, documentIds, openDocuments }) {
  const st = useTerminal();
  const run = st.runs[symbol];
  const [confirm, setConfirm] = useState(false);
  const poll = useRunPoller(symbol);
  // A run started elsewhere (another browser, the API) is picked up from the server.
  useEffect(() => {
    if (run || !st.server.tradingagents) return;
    getLatestRun(symbol).then((r) => {
      setRun(symbol, toRun(symbol, r));
      if (r.status === 'running') poll(r.id);
    }).catch(() => {});
  }, [symbol, st.server.tradingagents]); // eslint-disable-line react-hooks/exhaustive-deps
  const canRun = st.server.tradingagents && st.server.llm;
  // A live run is dated today in the exchange's own calendar, as the framework's CLI does: a past
  // date makes its point-in-time guard withhold statements it cannot prove were public then.
  const runDate = localNow(BY_SYMBOL[symbol].market).date;
  const running = run?.status === 'running';
  const filed = STAGE_LIST.filter((s) => run?.reports?.[s.key]).length;
  const code = BY_SYMBOL[symbol].code ?? symbol;
  const why = excerpt(run?.reports?.final_trade_decision);

  async function launch() {
    setConfirm(false);
    try {
      const r = await startRun(symbol, runDate, documentIds);
      setRun(symbol, { id: r.id, symbol, date: runDate, status: 'running', sample: false, reports: {}, model: r.model, sources: r.sources, documentIds });
      poll(r.id);
    } catch (e) {
      setRun(symbol, { symbol, date: runDate, status: 'error', reports: {}, error: e.message });
    }
  }

  const word = run?.rating === 'Review' ? 'Needs review' : run?.rating ?? (running ? 'In session' : run?.status === 'error' ? 'Run stopped' : 'Not yet rated');
  const quiet = !run?.rating;
  return (
    <section className="verdict" aria-labelledby="vd-h">
      <div>
        <h2 id="vd-h" className={`verdict-word ${quiet ? 'quiet' : ''}`}>{word}</h2>
        <p className="verdict-why">
          {why || (running
            ? `${filed} of ${STAGE_LIST.length} reports filed. The analysts are still arguing it out.`
            : run?.status === 'error'
              ? `The run stopped: ${run.error}`
              : `Twelve agents read ${code}’s price action, news, sentiment and the same fundamentals this page shows, argue bull against bear, and a portfolio manager rules.`)}
        </p>
        <p className="notice">
          {run ? (
            <>
              {run.model ? `${run.model}. ` : ''}Data to the close of {longDate(run.date ?? runDate)}.
              {run.usage ? ` ${int(run.usage.calls)} model calls, ${int(run.usage.tokens_in)} tokens in, ${int(run.usage.tokens_out)} out.` : ''}
              {' '}<button className="linkbtn" onClick={() => document.getElementById('ag-h')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Read the twelve reports</button>
            </>
          ) : 'TradingAgents is a research framework. Its output is not financial, investment or trading advice.'}
        </p>
      </div>
      <div className="verdict-side">
        <div className="rating-scale" aria-label="Rating">
          {RATINGS.map((r) => <span key={r} className={run?.rating === r ? 'on' : ''}>{r}</span>)}
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={!canRun || running} onClick={() => setConfirm(true)}>
            {running ? 'Agents working…' : run && !run.sample ? 'Run again' : 'Run TradingAgents'}
          </button>
          {!canRun && <span className="notice" style={{ maxWidth: 240 }}>{st.server.tradingagents ? 'Add an LLM API key to server/.env to run live.' : 'Start server/app.py to run TradingAgents live.'}</span>}
          {run?.status === 'error' && canRun && <button className="linkbtn" onClick={() => setConfirm(true)}>Retry</button>}
          <button className="linkbtn" onClick={openDocuments}>Company documents{documentIds.length ? ` (${documentIds.length} selected)` : ''}</button>
        </div>
        {confirm && (
          <div role="dialog" aria-label="Confirm run" className="empty" style={{ borderStyle: 'solid', color: 'var(--text)' }}>
            Run all agents on {code} ({symbol}) with data to {longDate(runDate)}? It calls your LLM provider and uses your API credits. The agents get the same fundamentals the page shows.
            {documentIds.length > 0 && <p>{documentIds.length} selected company report{documentIds.length === 1 ? '' : 's'}: extracted passages and their source metadata will also be sent to your configured LLM provider. The whole PDF is not sent.</p>}
            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button className="btn small primary" onClick={launch}>Start run</button>
              <button className="btn small" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// Which reports read together: the research debate as two sides, the risk debate as three.
const SIDES = {
  bull_history: ['bull_history', 'bear_history'],
  bear_history: ['bull_history', 'bear_history'],
  aggressive_history: ['aggressive_history', 'neutral_history', 'conservative_history'],
  neutral_history: ['aggressive_history', 'neutral_history', 'conservative_history'],
  conservative_history: ['aggressive_history', 'neutral_history', 'conservative_history'],
};

/** The twelve reports: the pipeline strip, then the chosen report, or the whole debate side by side. */
function AgentPanel({ symbol }) {
  const st = useTerminal();
  const run = st.runs[symbol];
  const [sel, setSel] = useState('final_trade_decision');
  const running = run?.status === 'running';
  const filed = STAGE_LIST.filter((s) => run?.reports?.[s.key]).length;
  // A fresh run: follow the first analyst as it files.
  useEffect(() => { if (running && filed === 0) setSel('market_report'); }, [running, filed]);
  const code = BY_SYMBOL[symbol].code ?? symbol;
  const cols = SIDES[sel] ?? [sel];
  const emptyFor = (role) => (running ? `The ${role} has not filed yet. Reports appear here as each agent finishes.` : run ? 'This agent filed nothing in this run.' : `No run for ${code} yet. Run TradingAgents above to get all twelve reports and a rating.`);

  return (
    <section className="panel" aria-labelledby="ag-h">
      <div className="panel-head">
        <h2 id="ag-h">The twelve reports</h2>
        <span className="notice">{run ? `${filed} of ${STAGE_LIST.length} filed` : 'No run for this company yet.'}</span>
      </div>

      <div className="pipeline" role="tablist" aria-label="Agents">
        {STAGES.map((g) => (
          <div key={g.group} className="pipe-group">
            <h4>{g.group}</h4>
            <div className="pipe-items">
              {g.items.map((s) => {
                const state = stageState(run, s.key);
                return (
                  <button key={s.key} role="tab" className="pipe-item" aria-selected={sel === s.key} data-state={state} onClick={() => setSel(s.key)}>
                    <span className="nm">{s.name}</span>
                    <span className="st">{STATE_TEXT[state]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="panel-body" style={{ paddingTop: 16 }}>
        <div className="debate" style={{ '--cols': cols.length }}>
          {cols.map((k) => {
            const s = STAGE_LIST.find((x) => x.key === k);
            // Debate histories open with the speaker's name; the column heading already says who.
            const text = run?.reports?.[k]?.replace(/^\s*(Bull|Bear|Aggressive|Risky|Neutral|Conservative|Safe) (Analyst|Researcher)\s*:\s*/i, '');
            return (
              <div key={k}>
                <h3 className={cols.length > 1 && k === sel ? 'on' : ''}>{s.role}<span className="muted" style={{ fontFamily: 'var(--font)', fontSize: 12, fontWeight: 400, marginLeft: 10 }}>{s.about}</span></h3>
                {text ? <Markdown text={text} sources={run?.sources} /> : <div className="empty">{emptyFor(s.role)}</div>}
              </div>
            );
          })}
        </div>
        {!!run?.sources?.length && <details className="run-sources"><summary>Company report passages supplied to this run ({run.sources.length})</summary><ul>{run.sources.map((source) => <li key={source.citation}><a className="linkbtn" href={documentFile(source.documentId, source.page)} target="_blank" rel="noreferrer">{source.title} · PDF page {source.page}</a></li>)}</ul></details>}
        <p className="notice" style={{ marginTop: 16 }}>TradingAgents is a research framework. Its output is not financial, investment or trading advice.</p>
      </div>
    </section>
  );
}

const Dash = () => <span className="muted">—</span>;

/** A symbol outside the built-in list: fetch it from the server, or say why that is not possible. */
function Opening({ symbol }) {
  const st = useTerminal();
  const [err, setErr] = useState(null);
  const live = market.mode === 'live';
  // Wait for the health check, and for the feed to finish connecting when there is one.
  const ready = st.server.checked && (live || !st.server.feed);
  useEffect(() => {
    if (!ready) return;
    setErr(null);
    openSymbol(symbol).then(() => select(symbol)).catch((e) => setErr(e.message));
  }, [symbol, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="title-row"><div><h1>{symbol}</h1><p className="sub">{err ? 'Could not open this symbol.' : 'Opening from Yahoo Finance…'}</p></div></div>
      {err ? (
        <div className="empty">{err} Try the <a className="linkbtn" href="#/watchlist">watchlist</a>, or search by company name above.</div>
      ) : (
        <div className="panel" aria-busy="true"><div className="panel-body"><div className="skel" style={{ height: 14, width: '40%' }} /><div className="skel" style={{ height: 240, marginTop: 16 }} /></div></div>
      )}
    </>
  );
}

export default function Detail({ symbol }) {
  const [companyTab, setCompanyTab] = useState('financials');
  const [documentIds, setDocumentIds] = useState([]);
  useEffect(() => { setDocumentIds([]); setCompanyTab('financials'); }, [symbol]);
  const st = useTerminal();
  const known = !!BY_SYMBOL[symbol] && !!market.symbols[symbol]?.daily?.length;
  useEffect(() => { if (known && st.selected !== symbol) select(symbol); }, [symbol, known]); // eslint-disable-line react-hooks/exhaustive-deps
  const fc = useForecast(symbol);

  if (!known) return <Opening symbol={symbol} />;

  const u = BY_SYMBOL[symbol];
  const mk = MARKETS[u.market];
  const q = quote(symbol);
  const s = stats(symbol);
  const acct = snapshot(allFills());
  const p = acct.positions.find((x) => x.symbol === symbol);
  const run = st.runs[symbol];
  const plan = run?.stops;
  const P = (v) => price(v, u.ccy);
  const session = market.sessions[u.market];
  const code = u.code ?? symbol;
  const watched = WATCHLIST[u.market].includes(symbol) || (st.watch?.[u.market] ?? []).includes(symbol);
  const builtIn = WATCHLIST[u.market].includes(symbol);

  const daily = market.symbols[symbol].daily;
  const closes = daily.map((b) => b.c);
  const back = (n) => (closes.length > n ? q.last / closes[closes.length - n] - 1 : null);
  const ind = { s50: sma(closes, 50), s200: sma(closes, 200), rsi: closes.length > 15 ? rsi(closes) : null, macd: closes.length > 26 ? macd(closes) : null, atr: daily.length > 15 ? atr(daily) : null };
  const openTicket = () => { select(symbol); go('/'); };

  return (
    <>
      <div className="title-row">
        <div>
          <h1>{code} <span style={{ fontWeight: 400, color: 'var(--muted)', fontSize: 20 }}>{u.name}</span></h1>
          <p className="sub">
            {u.sector}{u.industry && u.industry !== u.sector ? `, ${u.industry}` : ''}, quoted on {u.exchange} in {u.ccy}{u.listed && u.listed !== u.exchange ? `, listed on ${u.listed}` : ''}.
          </p>
        </div>
        <div className="kpis">
          <div className="kpi"><div className="label">Last, {u.ccy}</div><div className="value lead num"><Px value={q.last} dir={q.dir}>{P(q.last)}</Px></div></div>
          <div className="kpi"><div className="label">Change, vs prior close</div><div className={`value num ${tone(q.change)}`}>{chg(q.change)}<span className="sfx" style={{ color: 'inherit' }}>{pct(q.changePct)}</span></div></div>
          <div className="kpi" style={{ alignSelf: 'center', display: 'flex', gap: 8 }}>
            <button className="btn small" onClick={openTicket}>Trade {code}</button>
            <a className="btn small" href={`#/alerts/${symbol}`}>Alert</a>
            {!builtIn && <button className="btn small" onClick={() => toggleWatch(symbol)}>{watched ? 'Unwatch' : 'Watch'}</button>}
          </div>
        </div>
      </div>

      <Verdict symbol={symbol} documentIds={documentIds} openDocuments={() => { setCompanyTab('documents'); document.getElementById('company-data')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />

      <div className="dt-grid">
        <section className="panel" aria-labelledby="dc-h">
          <div className="panel-head">
            <h2 id="dc-h">Chart</h2>
            <span className="notice">Wheel to zoom, drag to pan, click a bar for its figures.</span>
          </div>
          <div className="panel-body" style={{ padding: 0 }}>
            <PriceChart symbol={symbol} height={440} />
          </div>
        </section>

        <section className="panel" aria-labelledby="kf-h">
          <div className="panel-head"><h2 id="kf-h">Session</h2><span className="notice">{longDate(session.date)}, {u.exchange}</span></div>
          <div className="panel-body kv num">
            <span className="k">Prior close</span><span className="v">{P(q.prevClose)}</span>
            <span className="k">Open</span><span className="v">{P(q.open)}</span>
            <span className="k">Day range</span><span className="v">{P(q.low)} – {P(q.high)}</span>
            <span className="k">Volume</span><span className="v">{int(q.volume)}</span>
            <span className="k">30-day average volume</span><span className="v">{vol(s.avgVol)}</span>
            <span className="k">52-week range</span><span className="v">{P(s.low52)} – {P(s.high52)}</span>
            <span className="k">Change, 1 week</span><span className={`v ${tone(back(5))}`}>{pct(back(5))}</span>
            <span className="k">Change, 1 month</span><span className={`v ${tone(back(21))}`}>{pct(back(21))}</span>
            <span className="k">Change, 1 year</span><span className={`v ${tone(back(251))}`}>{pct(back(251))}</span>
            <span className="k">Hours</span><span className="v">{hhmm(mk.openMin)}–{hhmm(mk.closeMin)} {mk.tzShort}</span>
          </div>
        </section>
      </div>

      <div className="dt-three" style={{ marginTop: 'var(--gap)' }}>
        <section className="panel" aria-labelledby="yp-h">
          <div className="panel-head"><h2 id="yp-h">Your position</h2>{p && <span className="num muted" style={{ fontSize: 12 }}>{pct(p.weight, { sign: false, digits: 1 })} of the account</span>}</div>
          {p ? (
            <div className="panel-body kv num">
              <span className="k">Shares</span><span className="v">{int(p.qty)}</span>
              <span className="k">Average cost</span><span className="v">{P(p.avg)}</span>
              <span className="k">Market value</span><span className="v">{money(p.value, { ccy: u.ccy })}</span>
              <span className="k">Unrealised</span><span className="v">{money(p.unreal, { sign: true, ccy: u.ccy })}<span className="muted">{pct(p.unrealPct)}</span></span>
              <span className="k">Day P&amp;L</span><span className={`v ${tone(p.day)}`}>{money(p.day, { sign: true, ccy: u.ccy })}</span>
            </div>
          ) : (
            <div className="panel-body kv num">
              <span className="k">Shares</span><span className="v">0</span>
              <span className="k">Average cost</span><span className="v"><Dash /></span>
              <span className="k">Market value</span><span className="v">{money(0, { ccy: u.ccy })}</span>
              <span className="k">Unrealised</span><span className="v"><Dash /></span>
              <span className="k">No position yet</span><span className="v"><button className="linkbtn" onClick={openTicket}>Open the order ticket</button></span>
            </div>
          )}
        </section>

        <section className="panel" aria-labelledby="in-h">
          <div className="panel-head"><h2 id="in-h">Indicators</h2><span className="notice">From daily closes</span></div>
          <div className="panel-body kv num">
            <span className="k">50-day average</span><span className="v">{ind.s50 == null ? <Dash /> : <>{P(ind.s50)}<span className="muted">{pct(q.last / ind.s50 - 1)}</span></>}</span>
            <span className="k">200-day average</span><span className="v">{ind.s200 == null ? <Dash /> : <>{P(ind.s200)}<span className="muted">{pct(q.last / ind.s200 - 1)}</span></>}</span>
            <span className="k">RSI, 14 days</span><span className="v">{ind.rsi == null ? <Dash /> : <>{ind.rsi.toFixed(1)}<span className="muted">{ind.rsi > 70 ? 'overbought' : ind.rsi < 30 ? 'oversold' : 'neutral'}</span></>}</span>
            <span className="k">MACD histogram</span><span className="v">{ind.macd == null ? <Dash /> : <>{chg(ind.macd.hist)}<span className="muted">{ind.macd.hist > 0 ? 'rising' : 'falling'}</span></>}</span>
            <span className="k">ATR, 14 days</span><span className="v">{ind.atr == null ? <Dash /> : <>{P(ind.atr)}<span className="muted">{pct(ind.atr / q.last, { sign: false })} a day</span></>}</span>
          </div>
        </section>

        <section className="panel" aria-labelledby="tp-h">
          <div className="panel-head"><h2 id="tp-h">Trade plan from the run</h2>{run && <span className="notice">{run.sample ? 'Sample' : longDate(run.date)}</span>}</div>
          {plan ? (
            <div className="panel-body kv num">
              <span className="k">Add on pullback to</span><span className="v">{plan.entryLo != null ? <>{P(plan.entryLo)}<span className="muted">{pct(plan.entryLo / q.last - 1)}</span></> : <span className="muted">No add</span>}</span>
              <span className="k">Stop, on a close below</span><span className="v">{P(plan.stop)}<span className="muted">{pct(plan.stop / q.last - 1)}</span></span>
              <span className="k">Target</span><span className="v">{P(plan.target)}<span className="muted">{pct(plan.target / q.last - 1)}</span></span>
              <span className="k">Risk per share, from last</span><span className="v">{P(q.last - plan.stop)}</span>
              <span className="k">Reward to risk</span><span className="v">{((plan.target - q.last) / (q.last - plan.stop)).toFixed(2)}</span>
            </div>
          ) : (
            <div className="panel-body kv num">
              <span className="k">Add on pullback to</span><span className="v"><Dash /></span>
              <span className="k">Stop, on a close below</span><span className="v"><Dash /></span>
              <span className="k">Target</span><span className="v"><Dash /></span>
              <span className="k">Risk per share</span><span className="v"><Dash /></span>
              <span className="k">{run?.status === 'done' ? 'Read the Trader’s report for levels' : 'Levels appear after a run'}</span><span className="v" />
            </div>
          )}
        </section>

        <section className="panel" aria-labelledby="kr-h">
          <div className="panel-head"><h2 id="kr-h">Kronos projection</h2><span className="notice">{fc?.doc ? `From the ${shortDate(fc.doc.asOf)} close` : 'K-line model'}</span></div>
          {fc?.doc ? (() => {
            const d = fc.doc;
            const end = d.days[d.days.length - 1];
            return (
              <div className="panel-body kv num">
                <span className="k">Median, {d.horizon} sessions out</span><span className="v">{P(end.p50)}<span className="muted">{pct(end.p50 / d.last - 1)}</span></span>
                <span className="k">10th to 90th percentile</span><span className="v">{P(end.p10)} – {P(end.p90)}</span>
                <span className="k">Paths above {P(d.last)}</span><span className="v">{Math.round(d.up * 100)}%<span className="muted">of {d.paths}</span></span>
                <span className="k">Model</span><span className="v muted" style={{ fontFamily: 'var(--font)' }}>{d.model.replace('NeoQuasar/', '')}, {d.seconds}s on {d.device}</span>
                <span className="k">A projection of the price series, not advice</span><span className="v" />
              </div>
            );
          })() : (
            <div className="panel-body">
              <div className="empty">
                {fc?.loading ? 'Computing the projection. The first one loads the model and takes about ten seconds.'
                  : fc?.error ? fc.error
                  : market.mode === 'live' ? 'No projection yet.' : 'Start the server for a Kronos projection of the next ten sessions.'}
              </div>
            </div>
          )}
        </section>
      </div>

      <div style={{ marginTop: 'var(--gap)' }}>
        <AgentPanel symbol={symbol} />
      </div>

      <div id="company-data" style={{ marginTop: 'var(--gap)', scrollMarginTop: 'calc(var(--topbar) + 16px)' }}>
        <Tabs className="page" label="Company data" value={companyTab} onChange={setCompanyTab} items={[{ id: 'financials', label: 'Financials' }, { id: 'documents', label: `Documents${documentIds.length ? ` (${documentIds.length} selected)` : ''}` }]} />
        {companyTab === 'financials' ? <Fundamentals symbol={symbol} /> : <Documents key={symbol} symbol={symbol} selected={documentIds} onSelection={setDocumentIds} />}
      </div>
    </>
  );
}
