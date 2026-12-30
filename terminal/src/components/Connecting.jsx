import { market, endConnecting } from '../data/market.js';
import { useTerminal } from '../data/store.js';

/** Shown on a hosted site until real prices arrive, so a visitor never mistakes simulated ones for them. */
export default function Connecting() {
  useTerminal();
  const p = market.progress;
  return (
    <section className="connecting" aria-labelledby="connecting-h">
      <h1 id="connecting-h">Connecting to live data…</h1>
      <p className="sub" role="status">
        {p ? 'Loading prices from Yahoo Finance.' : 'The server sleeps when nobody is using it. Waking it can take about a minute.'}
      </p>
      <progress aria-label="Symbols loaded" max={p?.total ?? 1} value={p ? p.done : undefined} />
      {p && <p className="num muted">{p.done} of {p.total} symbols</p>}
      <button type="button" className="linkbtn" onClick={endConnecting}>Use simulated prices for now</button>
    </section>
  );
}

/** Says plainly that the prices on screen are not real. */
export function SimulatedNotice() {
  return (
    <p className="simulated-notice" role="status">
      <b>Simulated prices.</b> {market.feedError ? 'The live feed is unavailable; trying again every minute.' : 'Live prices will replace them once the server answers.'}
    </p>
  );
}
