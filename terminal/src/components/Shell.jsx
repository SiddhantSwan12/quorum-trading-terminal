import { useEffect, useRef, useState } from 'react';
import { IconOverview, IconList, IconAnalytics, IconAgents, IconScreen, IconBell, IconJournal, Mark } from './Icons.jsx';
import { UNIVERSE, MARKETS, BY_SYMBOL } from '../data/universe.js';
import { market, quote } from '../data/market.js';
import { useTerminal, select } from '../data/store.js';
import { ACCOUNT } from '../data/account.js';
import { isLive, openSymbol } from '../data/live.js';
import { searchSymbols } from '../lib/api.js';
import { go } from '../lib/router.js';
import { hhmmss, price, pct, tone } from '../lib/format.js';

function SymbolSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [remote, setRemote] = useState([]); // listings from Yahoo not yet in the list
  const [busy, setBusy] = useState(null); // { symbol } while a listing is being opened, or { error }
  const input = useRef(null);
  useEffect(() => {
    const on = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  const needle = q.trim().toUpperCase();
  const local = needle
    ? UNIVERSE.filter((u) => market.symbols[u.symbol]).filter((u) => (u.code ?? u.symbol).startsWith(needle) || u.symbol.startsWith(needle) || u.name.toUpperCase().includes(needle)).slice(0, 7)
    : [];
  // Any listed company, through the server, once two characters are typed.
  useEffect(() => {
    if (!isLive() || needle.length < 2) { setRemote([]); return; }
    let on = true;
    const t = setTimeout(() => {
      searchSymbols(needle).then((r) => { if (on) setRemote(r.results.filter((x) => !BY_SYMBOL[x.symbol]).slice(0, 6)); }).catch(() => { if (on) setRemote([]); });
    }, 220);
    return () => { on = false; clearTimeout(t); };
  }, [needle]);
  const hits = [...local.map((u) => ({ kind: 'local', symbol: u.symbol, code: u.code ?? u.symbol, name: u.name, exchange: u.exchange, ccy: u.ccy })), ...remote.map((r) => ({ kind: 'remote', ...r }))];

  async function choose(h) {
    if (h.kind === 'local') {
      select(h.symbol); go(`/symbol/${h.symbol}`); setQ(''); setOpen(false); input.current?.blur();
      return;
    }
    setBusy({ symbol: h.symbol });
    try {
      await openSymbol(h.symbol);
      select(h.symbol); go(`/symbol/${h.symbol}`); setQ(''); setOpen(false); setBusy(null); input.current?.blur();
    } catch (e) {
      setBusy({ error: `${h.code}: ${e.message}` });
    }
  }

  return (
    <div className="search">
      <input
        role="combobox"
        aria-expanded={open && !!needle}
        aria-controls="symbol-results"
        aria-autocomplete="list"
        aria-activedescendant={open && needle && hits[i] ? `symbol-result-${i}` : undefined}
        ref={input}
        value={q}
        placeholder={isLive() ? 'Any company: NVDA, Avantel, Tata Motors…' : 'Find a symbol: NVDA, RELIANCE, TCS…'}
        aria-label="Find a symbol"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setI(0); setBusy(null); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, hits.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
          if (e.key === 'Enter' && hits[i]) choose(hits[i]);
          if (e.key === 'Escape') { setQ(''); input.current?.blur(); }
        }}
      />
      <kbd>/</kbd>
      {open && needle && (
        <div className="search-results" id="symbol-results" role="listbox" aria-label="Matching companies">
          {hits.length === 0 && !busy && (
            <div className="notice" style={{ padding: 8 }}>
              {isLive() ? (needle.length < 2 ? 'Type two or more letters.' : `No listed company matches “${q}”.`) : `No symbol matches “${q}” in the built-in list. Start the server to search every NSE, BSE and US listing.`}
            </div>
          )}
          {hits.map((h, k) => (
            <button id={`symbol-result-${k}`} key={h.symbol} role="option" aria-selected={k === i} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(h)}>
              <span><span className="sym">{h.code}</span><span className="xch">{h.exchange}</span></span>
              <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.name}</span>
              {h.kind === 'local' && market.connecting ? null : h.kind === 'local' ? (
                <span className="num">{price(quote(h.symbol).last, h.ccy)} <span className={tone(quote(h.symbol).changePct)}>{pct(quote(h.symbol).changePct)}</span></span>
              ) : (
                <span className="faint" style={{ fontSize: 12 }}>{busy?.symbol === h.symbol ? 'Opening…' : 'Open'}</span>
              )}
            </button>
          ))}
          {busy?.error && <div className="error" style={{ padding: 8 }}>{busy.error}</div>}
        </div>
      )}
    </div>
  );
}

function Clocks() {
  useTerminal();
  const live = market.mode === 'live';
  return (
    <div className="clocks" aria-label="Market clocks">
      {Object.values(MARKETS).map((mk) => {
        const open = market.isOpen(mk.id);
        const replay = market.sessions[mk.id].replay && !live && !market.connecting;
        return (
          <span className="clock" key={mk.id}>
            <span className="mk">{mk.exchanges}</span>
            <span className="num">{hhmmss(market.clockSec(mk.id))} {mk.tzShort}</span>
            <span className={`st ${open ? 'open' : ''}`}>{open ? (replay ? 'Replay' : 'Open') : 'Closed'}</span>
          </span>
        );
      })}
      <span className="clock faint" title={market.feedError ? `Live feed failed: ${market.feedError}. Retrying every minute.` : 'Where prices come from'}>
        {live ? 'Yahoo Finance, delayed' : market.connecting ? 'Connecting to live data…' : market.feedError ? 'Simulated; live feed retrying' : 'Simulated prices'}
      </span>
    </div>
  );
}

const NAV = [
  { id: 'overview', href: '#/', label: 'Overview', Icon: IconOverview },
  { id: 'list', href: '#/watchlist', label: 'Watchlist', Icon: IconList },
  { id: 'screen', href: '#/screen', label: 'Screener', Icon: IconScreen },
  { id: 'analytics', href: '#/analytics', label: 'Analytics', Icon: IconAnalytics, optional: true },
  { id: 'alerts', href: '#/alerts', label: 'Alerts', Icon: IconBell, optional: true },
  { id: 'journal', href: '#/journal', label: 'Journal', Icon: IconJournal },
  { id: 'lab', href: '#/lab', label: 'Research lab', Icon: IconAnalytics, optional: true },
  { id: 'detail', href: null, label: 'Company', Icon: IconAgents },
];

export default function Shell({ route, children }) {
  const st = useTerminal();
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); }, [route.name]);
  useEffect(() => {
    if (!more) return;
    const close = (event) => { if (event.key === 'Escape') setMore(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [more]);
  const code = BY_SYMBOL[st.selected]?.code ?? st.selected;
  return (
    <div className="shell">
      <a className="skip-link" href="#workspace" onClick={(e) => { e.preventDefault(); document.getElementById('workspace')?.focus(); }}>Skip to workspace</a>
      <nav className="rail" aria-label="Screens">
        <a className="rail-mark" href="#/" aria-label="Quorum, overview"><Mark /></a>
        <div className="rail-nav">
          {NAV.map(({ id, href, label, Icon, optional }) => (
            <a
              key={id}
              className={`rail-item ${optional || id === 'journal' ? 'secondary-nav' : ''}`}
              href={href ?? `#/symbol/${st.selected}`}
              aria-current={route.name === id ? 'page' : undefined}
              aria-label={id === 'detail' ? `Company page for ${code}` : label}
            >
              <Icon />
              <span className="rail-label">{label}</span>
              <span className="rail-tip">{id === 'detail' ? `Company, ${code}` : label}</span>
            </a>
          ))}
          <button className="rail-item more-toggle" type="button" aria-expanded={more} aria-controls="more-navigation" onClick={() => setMore(!more)}>
            <span className="more-dots" aria-hidden="true">···</span><span className="rail-label">More</span>
          </button>
        </div>
        <div className="rail-footer"><span className="paper-dot" />Paper<span className="faint">{ACCOUNT.id}</span></div>
      </nav>
      {more && <><button className="nav-dismiss" aria-label="Close navigation" onClick={() => setMore(false)} /><nav className="more-navigation" id="more-navigation" aria-label="More screens">{NAV.filter((n) => n.optional || n.id === 'journal').map(({ id, href, label, Icon }) => <a key={id} href={href} aria-current={route.name === id ? 'page' : undefined}><Icon />{label}</a>)}</nav></>}
      <header className="topbar">
        <div className="brand">
          <b>Quorum</b>
          <span className="workspace-label">Trading desk</span>
          <span className="scope">{ACCOUNT.name} {ACCOUNT.id}</span>
        </div>
        <SymbolSearch />
        <Clocks />
      </header>
      <main id="workspace" tabIndex={-1} className={`canvas screen-${route.name}`}>{children}</main>
      {st.flash && <Toast key={st.flash.id + st.flash.text} text={st.flash.text} />}
    </div>
  );
}

function Toast({ text }) {
  const [on, setOn] = useState(true);
  useEffect(() => { const t = setTimeout(() => setOn(false), 3200); return () => clearTimeout(t); }, []);
  return on ? <div className="toast" role="status">{text}</div> : null;
}
