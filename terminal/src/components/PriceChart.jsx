// The price chart: TradingView's Lightweight Charts (Apache-2.0), themed from the terminal's tokens,
// with the toolbars a trader expects: intervals and range presets, chart types, indicators in the
// pane or beneath it, compare, alerts drawn as lines, trend and horizontal lines, log scale,
// snapshot and fullscreen. The Kronos projection is drawn past the last daily bar.
import { useEffect, useRef, useState } from 'react';
import {
  createChart, CandlestickSeries, BarSeries, AreaSeries, LineSeries, BaselineSeries, HistogramSeries,
  ColorType, LineStyle, CrosshairMode, PriceScaleMode,
} from 'lightweight-charts';
import { useBars, INTERVALS, INTRADAY, RANGES, dayStart, isoOf, minuteOf } from '../data/bars.js';
import { market, orderBook } from '../data/market.js';
import { useForecast } from '../data/forecast.js';
import { useTerminal, setChart, addDrawing, clearDrawings, removeLastDrawing, addAlert, removeAlert, prefillTicket } from '../data/store.js';
import { BY_SYMBOL, MARKETS, UNIVERSE } from '../data/universe.js';
import { price, vol, longDate, hhmm, shortDate, pct } from '../lib/format.js';
import { smaSeries, emaSeries, rsiSeries, macdSeries, bollingerSeries, vwapSeries, heikinAshi } from '../lib/indicators.js';
import { go } from '../lib/router.js';
import { BandPrimitive } from './BandPrimitive.js';
import { Drawings } from './Drawings.js';
import { Chip, useMenuClose } from './Menu.jsx';
import { IconCross, IconTrend, IconTrash, IconCamera, IconExpand, IconFib, IconPosition, IconRect, IconText, IconRuler, IconMagnet, IconKeep, IconEye, IconUndo } from './Icons.jsx';

export const TYPES = [
  { id: 'candles', label: 'Candles' }, { id: 'hollow', label: 'Hollow candles' }, { id: 'bars', label: 'Bars' },
  { id: 'line', label: 'Line' }, { id: 'area', label: 'Area' }, { id: 'baseline', label: 'Baseline' }, { id: 'heikin', label: 'Heikin Ashi' },
];
export const INDICATORS = [
  { id: 'sma20', label: 'SMA 20', kind: 'overlay' }, { id: 'sma50', label: 'SMA 50', kind: 'overlay' }, { id: 'sma200', label: 'SMA 200', kind: 'overlay' },
  { id: 'ema9', label: 'EMA 9', kind: 'overlay' }, { id: 'ema21', label: 'EMA 21', kind: 'overlay' }, { id: 'boll', label: 'Bollinger 20, 2', kind: 'overlay' },
  { id: 'vwap', label: 'VWAP', kind: 'overlay', intraday: true }, { id: 'rsi', label: 'RSI 14', kind: 'pane' }, { id: 'macd', label: 'MACD 12, 26, 9', kind: 'pane' },
];
// The drawing tools: how many clicks each takes. Brush drags; cross and arrow draw nothing.
const TOOLS = {
  cross: 0, arrow: 0, trend: 2, ray: 2, extended: 2, hline: 1, hray: 1, vline: 1, fib: 2, long: 2, short: 2,
  rect: 2, brush: 0, text: 1, icon: 1, measure: 2,
};
const RAIL = [
  { id: 'cursor', title: 'Cursor', Icon: IconCross, items: [['cross', 'Cross'], ['arrow', 'Arrow, no crosshair']] },
  { id: 'lines', title: 'Lines', Icon: IconTrend, items: [['trend', 'Trend line'], ['ray', 'Ray'], ['extended', 'Extended line'], ['hline', 'Horizontal line'], ['hray', 'Horizontal ray'], ['vline', 'Vertical line']] },
  { id: 'fib', title: 'Fibonacci', Icon: IconFib, items: [['fib', 'Fib retracement']] },
  { id: 'position', title: 'Positions', Icon: IconPosition, items: [['long', 'Long position'], ['short', 'Short position']] },
  { id: 'shapes', title: 'Shapes', Icon: IconRect, items: [['rect', 'Rectangle'], ['brush', 'Brush']] },
  { id: 'notes', title: 'Annotate', Icon: IconText, items: [['text', 'Text'], ['icon', 'Icon']] },
  { id: 'measure', title: 'Measure', Icon: IconRuler, items: [['measure', 'Measure']] },
];
const TOOL_LABEL = Object.fromEntries(RAIL.flatMap((g) => g.items));
const ICONS = ['🚀', '⭐', '🎯', '⚠️', '🐂', '🐻', '✅', '❌', '🔥', '💡'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// Drawings from before the toolbar carried two named points or a price; they read as points now.
const norm = (d) => (d.points ? d : d.type === 'trend' ? { ...d, points: [d.a, d.b] } : d.type === 'hline' ? { ...d, points: [{ time: null, price: d.price }] } : d);
const SHORT = { sma20: 'SMA 20', sma50: 'SMA 50', sma200: 'SMA 200', ema9: 'EMA 9', ema21: 'EMA 21', boll: 'BB', vwap: 'VWAP', rsi: 'RSI', macd: 'MACD' };
const TOP_H = 32;
const BOTTOM_H = 26;

// Linked charts share calendar time, never logical bar indices: the same index
// can mean a different date on exchanges with different holidays or sessions.
const TIME_GROUPS = new Map();
const TIME_FORMATTERS = new Map();
const timeValue = (time) => typeof time === 'number' ? time : typeof time === 'string' ? Date.parse(time) / 1000
  : time && Number.isFinite(time.year) ? Date.UTC(time.year, time.month - 1, time.day) / 1000 : NaN;
const validRange = (range) => range && Number.isFinite(timeValue(range.from)) && Number.isFinite(timeValue(range.to)) && timeValue(range.from) < timeValue(range.to);
const rangeKey = (range) => validRange(range) ? `${timeValue(range.from)}|${timeValue(range.to)}` : '';
function zoneOffset(time, zone) {
  if (!TIME_FORMATTERS.has(zone)) TIME_FORMATTERS.set(zone, new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const parts = Object.fromEntries(TIME_FORMATTERS.get(zone).formatToParts(new Date(time * 1000)).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) / 1000 - Math.floor(time);
}
// Intraday bars encode the exchange's wall clock as UTC for local chart labels.
// Convert those wall-clock values to real UTC on the bus and back at each pane.
// Daily/weekly/monthly ranges remain fiscal calendar dates, without a zone shift.
const wallToUtc = (time, zone) => {
  const value = timeValue(time);
  if (!zone) return value;
  const first = value - zoneOffset(value, zone);
  return value - zoneOffset(first, zone);
};
const utcToWall = (time, zone) => zone ? timeValue(time) + zoneOffset(timeValue(time), zone) : timeValue(time);

function linkTimeRange(chart, name) {
  let group = TIME_GROUPS.get(name);
  if (!group) { group = { members: new Set(), context: null, range: null, broadcasting: false }; TIME_GROUPS.set(name, group); }
  const entry = { ready: false, applying: false, context: null, first: null, last: null, seen: '', detached: false, zone: null };
  const timeScale = chart.timeScale();

  entry.apply = (range) => {
    if (!entry.ready || entry.detached || entry.context !== group.context || !validRange(range)) return;
    // A requested date outside this company's loaded history must not make an
    // unrelated window the leader for the whole group.
    if (timeValue(range.to) < entry.first || timeValue(range.from) > entry.last) return;
    entry.applying = true;
    try {
      timeScale.setVisibleRange({ from: utcToWall(range.from, entry.zone), to: utcToWall(range.to, entry.zone) });
      // setVisibleRange may snap to available dates. Remember that resulting
      // window as well, so asynchronous callbacks do not echo it back to peers.
      entry.seen = rangeKey(timeScale.getVisibleRange());
    } catch { /* A series may have no renderable range while it is rebuilding. */ }
    finally { entry.applying = false; }
  };
  const changed = (range) => {
    if (!entry.ready || entry.applying || entry.detached || group.broadcasting || entry.context !== group.context || !validRange(range)) return;
    const key = rangeKey(range);
    if (key === entry.seen) return;
    entry.seen = key;
    group.range = { from: wallToUtc(range.from, entry.zone), to: wallToUtc(range.to, entry.zone) };
    group.broadcasting = true;
    try { for (const peer of group.members) if (peer !== entry) peer.apply(group.range); }
    finally { group.broadcasting = false; }
  };
  entry.begin = (context, zone = null) => {
    entry.ready = false;
    entry.context = context;
    entry.zone = zone;
    entry.seen = '';
    if (group.context !== context) { group.context = context; group.range = null; }
  };
  entry.complete = (bars) => {
    if (!bars?.length || entry.detached) return;
    entry.first = wallToUtc(bars[0].time, entry.zone);
    entry.last = wallToUtc(bars[bars.length - 1].time, entry.zone);
    entry.ready = true;
    if (group.range) entry.apply(group.range);
    else changed(timeScale.getVisibleRange());
  };
  entry.detach = () => {
    if (entry.detached) return;
    entry.detached = true;
    group.members.delete(entry);
    try { timeScale.unsubscribeVisibleTimeRangeChange(changed); } catch { /* Chart already removed. */ }
    if (!group.members.size) TIME_GROUPS.delete(name);
  };
  group.members.add(entry);
  timeScale.subscribeVisibleTimeRangeChange(changed);
  return entry;
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const rgba = (hex, a) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
const pts = (times, values) => times.map((t, i) => (values[i] == null ? null : { time: t, value: values[i] })).filter(Boolean);
const when = (time, intraday) => (intraday ? `${shortDate(isoOf(time))} ${hhmm(minuteOf(time))}` : longDate(isoOf(time)));

/** The indicator values per bar, by id, for the series and the legend. */
function compute(bars, ids, intraday) {
  const closes = bars.map((b) => b.close);
  const out = {};
  for (const id of ids) {
    if (id.startsWith('sma')) out[id] = smaSeries(closes, +id.slice(3));
    else if (id.startsWith('ema')) out[id] = emaSeries(closes, +id.slice(3));
    else if (id === 'boll') out.boll = bollingerSeries(closes, 20, 2);
    else if (id === 'vwap' && intraday) out.vwap = vwapSeries(bars);
    else if (id === 'rsi') out.rsi = rsiSeries(closes, 14);
    else if (id === 'macd') out.macd = macdSeries(closes, 12, 26, 9);
  }
  return out;
}

export default function PriceChart({ symbol, height, syncGroup = null }) {
  const st = useTerminal();
  const u = BY_SYMBOL[symbol];
  const mk = MARKETS[u.market];
  const { style, interval, period, indicators, log } = st.chart;
  const intraday = INTRADAY.has(interval);
  const root = useRef(null);
  const box = useRef(null);
  const api = useRef(null); // { chart, theme, main, volume, extras: [], median, alertLines: [], drawLines: [], prims: [], compare }
  const clickRef = useRef(null);
  const lastClick = useRef(null); // the library can report one click twice; the second within a beat is ignored
  const [hover, setHover] = useState(null);
  const [menu, setMenu] = useState(null);
  const [tool, setTool] = useState('cross');
  const [pending, setPending] = useState([]); // the points placed so far for a multi-click tool
  const [magnet, setMagnet] = useState(false);
  const [keep, setKeep] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [icon, setIcon] = useState('🚀');
  const [railMenu, setRailMenu] = useState(null);
  const [measure, setMeasure] = useState(null); // the measure box, until the next click
  const toolRef = useRef({}); // the latest tool state, for the chart's own event handlers
  const timeAtRef = useRef(null);
  const brush = useRef(null);
  useMenuClose(!!railMenu, () => setRailMenu(null));
  const [compare, setCompare] = useState(null);
  const [cmpText, setCmpText] = useState('');
  const [alertText, setAlertText] = useState('');
  useMenuClose(!!menu, () => setMenu(null));

  const feed = useBars(symbol, interval, period);
  const cmpFeed = useBars(compare ?? symbol, interval, period);
  const fc = useForecast(symbol);
  const doc = interval === '1d' ? fc?.doc : null;
  const bars = feed.bars;
  const data = bars ? (style === 'heikin' ? heikinAshi(bars) : bars) : null;
  const last = data?.[data.length - 1];
  const s = market.symbols[symbol];
  const P = (v) => price(v, u.ccy);
  const ids = indicators.filter((id) => id !== 'vwap' || intraday);
  const ind = useRef({});

  // The chart itself, once.
  useEffect(() => {
    const theme = {
      surface: css('--surface'), text: css('--text'), muted: css('--muted'), faint: css('--faint'), grid: css('--grid'), border: css('--border'),
      control: css('--control'), tag: css('--tag'), accent: css('--accent'), bar: css('--bar'), warning: css('--warning'),
      positive: css('--positive'), negative: css('--negative'), up: css('--candle-up'), down: css('--candle-down'), mono: css('--mono'),
    };
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: theme.surface }, textColor: theme.muted, fontFamily: theme.mono, fontSize: 11, panes: { separatorColor: theme.rule ?? theme.border, separatorHoverColor: rgba(theme.text, 0.1), enableResize: true } },
      grid: { vertLines: { color: theme.grid }, horzLines: { color: theme.grid } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: theme.control, labelBackgroundColor: theme.tag, width: 1, style: LineStyle.Solid },
        horzLine: { color: theme.control, labelBackgroundColor: theme.tag, width: 1, style: LineStyle.Solid },
      },
      rightPriceScale: { borderColor: theme.border, scaleMargins: { top: 0.08, bottom: 0.2 } },
      timeScale: { borderColor: theme.border, rightOffset: 3, minBarSpacing: 0.5 },
      handleScroll: true,
      handleScale: true,
    });
    api.current = { chart, theme, main: null, volume: null, extras: [], median: null, alertLines: [], draw: null, compare: null };
    chart.subscribeCrosshairMove((p) => {
      const a = api.current;
      if (!a?.main) return;
      const bar = p.time != null ? p.seriesData.get(a.main) : null;
      const v = p.time != null ? p.seriesData.get(a.volume)?.value : null;
      setHover(bar ? { ...bar, volume: v } : null);
      // The shape in progress follows the pointer.
      const { tool: t, pending: pend } = toolRef.current;
      if (!a.draw) return;
      if (pend?.length && p.point && TOOLS[t] > 1) {
        const price = a.main.coordinateToPrice(p.point.y);
        const time = p.time ?? timeAtRef.current?.(p.logical);
        if (price != null && time != null) a.draw.setPreview({ type: t, points: [...pend, { time, price, logical: p.logical }], rr: 2 });
      } else if (!pend?.length) a.draw.setPreview(null);
    });
    chart.subscribeClick((p) => clickRef.current?.(p));
    return () => { api.current?.sync?.detach(); chart.remove(); api.current = null; };
  }, []);

  useEffect(() => {
    const a = api.current;
    if (!a || !syncGroup) return;
    const linked = linkTimeRange(a.chart, syncGroup);
    a.sync = linked;
    linked.begin(`${interval}|${period}`, intraday ? mk.tz : null);
    if (a.main && data?.length) linked.complete(data);
    return () => { linked.detach(); if (a.sync === linked) a.sync = null; };
  }, [syncGroup]); // Calendar range is refreshed below whenever the series rebuilds.

  // The series: rebuilt when the symbol, interval, period, type, indicators, compare or projection change.
  const rebuildKey = `${symbol}|${interval}|${period}|${style}|${ids.join(',')}|${compare ?? ''}|${doc ? doc.asOf : ''}|${bars?.[0]?.time ?? 0}|${compare ? cmpFeed.bars?.[0]?.time ?? 0 : 0}`;
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.sync?.begin(`${interval}|${period}`, intraday ? mk.tz : null);
    if (!data?.length) return;
    const { chart, theme } = a;
    for (const key of ['main', 'volume', 'median']) if (a[key]) { chart.removeSeries(a[key]); a[key] = null; }
    for (const sr of a.extras) chart.removeSeries(sr);
    a.extras = [];
    if (a.compare) { chart.removeSeries(a.compare); a.compare = null; }
    a.alertLines = [];
    while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);
    chart.applyOptions({
      localization: { priceFormatter: (v) => P(v), timeFormatter: (t) => when(t, intraday) },
      timeScale: { timeVisible: intraday, secondsVisible: false },
    });
    const fmt = { type: 'price', precision: 2, minMove: 0.01 };
    let main;
    if (style === 'candles' || style === 'heikin') main = chart.addSeries(CandlestickSeries, { upColor: theme.up, downColor: theme.down, wickUpColor: theme.up, wickDownColor: theme.down, borderVisible: false, priceLineColor: theme.control, priceFormat: fmt });
    else if (style === 'hollow') main = chart.addSeries(CandlestickSeries, { upColor: rgba(theme.surface, 0), downColor: theme.down, wickUpColor: theme.up, wickDownColor: theme.down, borderVisible: true, borderUpColor: theme.up, borderDownColor: theme.down, priceLineColor: theme.control, priceFormat: fmt });
    else if (style === 'bars') main = chart.addSeries(BarSeries, { upColor: theme.up, downColor: theme.down, thinBars: false, priceLineColor: theme.control, priceFormat: fmt });
    else if (style === 'line') main = chart.addSeries(LineSeries, { color: theme.accent, lineWidth: 1.5, priceLineColor: theme.control, crosshairMarkerRadius: 3, priceFormat: fmt });
    else if (style === 'baseline') main = chart.addSeries(BaselineSeries, { baseValue: { type: 'price', price: s.prevClose }, topLineColor: theme.positive, topFillColor1: rgba(theme.positive, 0.25), topFillColor2: rgba(theme.positive, 0.02), bottomLineColor: theme.negative, bottomFillColor1: rgba(theme.negative, 0.02), bottomFillColor2: rgba(theme.negative, 0.25), lineWidth: 1.5, priceLineColor: theme.control, priceFormat: fmt });
    else main = chart.addSeries(AreaSeries, { lineColor: theme.accent, lineWidth: 1.5, topColor: rgba(theme.accent, 0.18), bottomColor: rgba(theme.accent, 0), priceLineColor: theme.control, crosshairMarkerRadius: 3, priceFormat: fmt });
    const ohlc = style === 'candles' || style === 'heikin' || style === 'hollow' || style === 'bars';
    main.setData(ohlc ? data : data.map((b) => ({ time: b.time, value: b.close })));
    const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', color: theme.bar, lastValueVisible: false, priceLineVisible: false });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    volume.setData(data.map((b) => ({ time: b.time, value: b.volume ?? 0 })));
    if (intraday && s.prevClose) main.createPriceLine({ price: s.prevClose, color: theme.muted, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Prev close' });
    a.main = main;
    a.volume = volume;
    const draw = new Drawings(theme, P);
    main.attachPrimitive(draw);
    draw.setBars(data.map((b) => b.time));
    a.draw = draw;

    // Indicators: overlays on the price pane, RSI and MACD in panes of their own.
    const times = data.map((b) => b.time);
    const vals = compute(bars, ids, intraday);
    ind.current = vals;
    const colors = { sma20: theme.faint, sma50: theme.accent, sma200: theme.warning, ema9: theme.text, ema21: theme.positive, vwap: theme.negative };
    const quiet = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false };
    let pane = 1;
    for (const id of ids) {
      if (id === 'boll' && vals.boll) {
        for (const [k, dash] of [['mid', LineStyle.Solid], ['upper', LineStyle.Dotted], ['lower', LineStyle.Dotted]]) {
          const sr = chart.addSeries(LineSeries, { color: theme.faint, lineWidth: 1, lineStyle: dash, ...quiet });
          sr.setData(pts(times, vals.boll[k]));
          a.extras.push(sr);
        }
      } else if (id === 'rsi' && vals.rsi) {
        const sr = chart.addSeries(LineSeries, { color: theme.accent, lineWidth: 1, priceFormat: { type: 'price', precision: 1, minMove: 0.1 }, lastValueVisible: true, priceLineVisible: false, crosshairMarkerVisible: false }, pane);
        sr.setData(pts(times, vals.rsi));
        for (const lvl of [30, 70]) sr.createPriceLine({ price: lvl, color: theme.control, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '' });
        a.extras.push(sr);
        pane++;
      } else if (id === 'macd' && vals.macd) {
        const h = chart.addSeries(HistogramSeries, { color: theme.bar, priceFormat: { type: 'price', precision: 2, minMove: 0.01 }, lastValueVisible: false, priceLineVisible: false }, pane);
        h.setData(times.map((t, i) => (vals.macd.hist[i] == null ? null : { time: t, value: vals.macd.hist[i], color: vals.macd.hist[i] >= 0 ? rgba(theme.positive, 0.5) : rgba(theme.negative, 0.5) })).filter(Boolean));
        const m = chart.addSeries(LineSeries, { color: theme.accent, lineWidth: 1, ...quiet }, pane);
        m.setData(pts(times, vals.macd.macd));
        const g = chart.addSeries(LineSeries, { color: theme.warning, lineWidth: 1, ...quiet }, pane);
        g.setData(pts(times, vals.macd.signal));
        a.extras.push(h, m, g);
        pane++;
      } else if (vals[id]) {
        const sr = chart.addSeries(LineSeries, { color: colors[id] ?? theme.faint, lineWidth: 1, ...quiet });
        sr.setData(pts(times, vals[id]));
        a.extras.push(sr);
      }
    }

    // Pane shares, once every pane exists: the price pane takes about three times an indicator pane.
    const panes = chart.panes();
    if (panes.length > 1) panes.forEach((pn, i) => pn.setStretchFactor(i === 0 ? 1 : 0.3));
    // Compare: the other symbol as a line, both read in percent from the first bar.
    if (compare && cmpFeed.bars?.length) {
      const sr = chart.addSeries(LineSeries, { color: theme.warning, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: true, title: BY_SYMBOL[compare]?.code ?? compare });
      sr.setData(cmpFeed.bars.map((b) => ({ time: b.time, value: b.close })));
      a.compare = sr;
    }
    chart.priceScale('right').applyOptions({ mode: compare ? PriceScaleMode.Percentage : log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal });

    // The projection, past the last daily bar.
    let extra = 0;
    if (doc) {
      const t0 = dayStart(doc.asOf);
      const median = chart.addSeries(LineSeries, { color: theme.muted, lineWidth: 1, lineStyle: LineStyle.Dashed, ...quiet });
      median.setData([{ time: t0, value: doc.last }, ...doc.days.map((d) => ({ time: dayStart(d.date), value: d.p50 }))]);
      const band = new BandPrimitive(rgba(theme.text, 0.07));
      median.attachPrimitive(band);
      band.setData([{ time: t0, lo: doc.last, hi: doc.last }, ...doc.days.map((d) => ({ time: dayStart(d.date), lo: d.p10, hi: d.p90 }))]);
      a.median = median;
      extra = doc.days.length;
    }
    // About one bar per seven pixels to start with; the trader zooms out for more.
    const ts = chart.timeScale();
    const show = Math.min(data.length, Math.max(40, Math.round((box.current?.clientWidth ?? 800) / 7)));
    ts.setVisibleLogicalRange({ from: data.length - show, to: data.length + extra + 2 });
    a.sync?.complete(data);
    setHover(null);
  }, [rebuildKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A refreshed dataset at the same key: new data, same view.
  useEffect(() => {
    const a = api.current;
    if (!a?.main || !data?.length) return;
    const ohlc = ['candles', 'heikin', 'hollow', 'bars'].includes(style);
    a.main.setData(ohlc ? data : data.map((b) => ({ time: b.time, value: b.close })));
    a.volume.setData(data.map((b) => ({ time: b.time, value: b.volume ?? 0 })));
    a.draw?.setBars(data.map((b) => b.time));
  }, [bars]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live: the last price moves the last bar between refreshes.
  useEffect(() => {
    const a = api.current;
    if (!a?.main || !last || !s?.last) return;
    const session = market.sessions[u.market].date;
    if (isoOf(last.time) !== session || interval === '1wk' || interval === '1mo') return;
    const ohlc = ['candles', 'heikin', 'hollow', 'bars'].includes(style);
    const bar = { ...last, close: s.last, high: Math.max(last.high, s.last), low: Math.min(last.low, s.last) };
    a.main.update(ohlc ? bar : { time: bar.time, value: bar.close });
  }, [s?.last]); // eslint-disable-line react-hooks/exhaustive-deps

  // Alerts as price lines; drawings and the measure box through the primitive.
  const alerts = st.alerts.filter((al) => al.symbol === symbol && (al.kind === 'above' || al.kind === 'below') && !al.firedAt);
  const drawings = (st.drawings[symbol] ?? []).map(norm);
  useEffect(() => {
    const a = api.current;
    if (!a?.main) return;
    const { main, theme } = a;
    for (const l of a.alertLines) main.removePriceLine(l);
    a.alertLines = alerts.map((al) => main.createPriceLine({ price: al.value, color: theme.warning, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: `Alert ${al.kind}` }));
    a.draw?.set([...drawings, ...(measure ? [measure] : [])]);
    a.draw?.setHidden(hidden);
  }, [rebuildKey, alerts.map((al) => al.id).join(), JSON.stringify(drawings), measure, hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  // The cursor tool decides the crosshair; Escape cancels a shape in progress.
  useEffect(() => { api.current?.chart.applyOptions({ crosshair: { mode: tool === 'arrow' ? CrosshairMode.Hidden : CrosshairMode.Normal } }); }, [tool]);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') { setPending([]); setMeasure(null); api.current?.draw?.setPreview(null); if (!toolRef.current.keep) setTool('cross'); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  // A fractional bar index to a time, past the last bar too, so a shape can reach into the empty space.
  const times = data ? data.map((b) => b.time) : [];
  const timeAtLogical = (l) => {
    if (l == null || !times.length) return null;
    const step = times.length > 1 ? times[times.length - 1] - times[times.length - 2] : 60;
    const i = Math.floor(l);
    if (i < 0) return null;
    if (i >= times.length - 1) return times[times.length - 1] + (l - (times.length - 1)) * step;
    return times[i] + (l - i) * (times[i + 1] - times[i]);
  };
  timeAtRef.current = timeAtLogical;
  toolRef.current = { tool, pending, magnet, keep, icon, measure };

  function finish(t) {
    setPending([]);
    api.current?.draw?.setPreview(null);
    if (!toolRef.current.keep || t === 'measure') setTool('cross');
  }

  // A click places the next point of the active tool.
  clickRef.current = (p) => {
    const a = api.current;
    const { tool: t, pending: pend, magnet: mag, icon: ic, measure: m } = toolRef.current;
    if (!a?.main || !p.point) return;
    if (m && (t === 'cross' || t === 'arrow')) { setMeasure(null); return; }
    if (!TOOLS[t] || t === 'brush') return;
    const lc = lastClick.current;
    if (lc && Date.now() - lc.at < 400 && Math.abs(lc.x - p.point.x) < 4 && Math.abs(lc.y - p.point.y) < 4) return;
    lastClick.current = { at: Date.now(), x: p.point.x, y: p.point.y };
    let price = a.main.coordinateToPrice(p.point.y);
    if (price == null) return;
    const bar = p.time != null ? p.seriesData.get(a.main) : null;
    if (mag && bar?.open != null) price = [bar.open, bar.high, bar.low, bar.close].reduce((best, v) => (Math.abs(v - price) < Math.abs(best - price) ? v : best));
    const time = p.time ?? timeAtLogical(p.logical);
    if (time == null) return;
    const points = [...pend, { time, price: Math.round(price * 100) / 100, logical: p.logical }];
    if (points.length < TOOLS[t]) { setPending(points); return; }
    if (t === 'measure') { setMeasure({ type: 'measure', points }); finish(t); return; }
    if (t === 'text') {
      const text = window.prompt('Text for the chart');
      if (text) addDrawing(symbol, { id: uid(), type: 'text', points, text });
      finish(t);
      return;
    }
    if (t === 'icon') { addDrawing(symbol, { id: uid(), type: 'icon', points, text: ic }); finish(t); return; }
    addDrawing(symbol, { id: uid(), type: t, points, ...(t === 'long' || t === 'short' ? { rr: 2 } : {}) });
    finish(t);
  };

  // The brush: a drag over the plot, with the chart's own panning off meanwhile.
  function brushPoint(e) {
    const a = api.current;
    const rect = box.current.getBoundingClientRect();
    const l = a.chart.timeScale().coordinateToLogical(e.clientX - rect.left);
    const price = a.main.coordinateToPrice(e.clientY - rect.top);
    const time = timeAtLogical(l);
    if (time == null || price == null) return;
    brush.current.push({ time, price: Math.round(price * 100) / 100 });
    a.draw?.setPreview({ type: 'brush', points: brush.current });
  }
  function onPointerDown(e) {
    if (tool !== 'brush' || !api.current?.main || e.button !== 0) return;
    api.current.chart.applyOptions({ handleScroll: false, handleScale: false });
    brush.current = [];
    e.currentTarget.setPointerCapture?.(e.pointerId);
    brushPoint(e);
  }
  function onPointerMove(e) { if (brush.current) brushPoint(e); }
  function onPointerUp() {
    if (!brush.current) return;
    const pts = brush.current;
    brush.current = null;
    api.current?.chart.applyOptions({ handleScroll: true, handleScale: true });
    api.current?.draw?.setPreview(null);
    if (pts.length > 2) addDrawing(symbol, { id: uid(), type: 'brush', points: pts });
    if (!keep) setTool('cross');
  }

  function snapshot() {
    const canvas = api.current?.chart.takeScreenshot();
    if (!canvas) return;
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement('a'), { href: url, download: `${u.code ?? symbol}-${interval}.png` });
      link.click();
      URL.revokeObjectURL(url);
    });
  }
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.current?.requestFullscreen?.();
  }
  function createAlert() {
    const v = Number(alertText);
    if (!Number.isFinite(v) || v <= 0) return;
    addAlert({ symbol, kind: v >= (s?.last ?? v) ? 'above' : 'below', value: v, note: 'From the chart' });
    setAlertText('');
    setMenu(null);
  }
  function toggleIndicator(id) {
    setChart({ indicators: indicators.includes(id) ? indicators.filter((x) => x !== id) : [...indicators, id] });
  }
  function trade(side, limit) {
    prefillTicket({ symbol, side, limit });
    if (window.location.hash !== '#/' && window.location.hash !== '') go('/');
  }

  const book = orderBook(symbol);
  // A quote worth acting on: real, and not a stale after-hours spread.
  const quote = book?.real && book.bids?.[0] && book.asks?.[0] && s?.last && book.spread / s.last < 0.01
    ? { bid: book.bids[0].price, ask: book.asks[0].price, spread: book.spread } : null;
  const shown = hover ?? (last ? { ...last, value: last.close } : null);
  const idx = shown && data ? data.findIndex((b) => b.time === shown.time) : -1;
  const prev = idx > 0 ? data[idx - 1].close : null;
  const change = shown && prev ? (shown.close ?? shown.value) / prev - 1 : null;
  const iv = INTERVALS.find((i) => i.id === interval);
  const cmpHits = cmpText.trim() ? UNIVERSE.filter((x) => x.symbol !== symbol && ((x.code ?? x.symbol).startsWith(cmpText.trim().toUpperCase()) || x.name.toUpperCase().includes(cmpText.trim().toUpperCase()))).slice(0, 6) : [];
  const legendVals = idx >= 0 ? ids.map((id) => {
    const v = ind.current[id];
    if (!v) return null;
    if (id === 'boll') return v.mid[idx] == null ? null : [id, `${P(v.lower[idx])} ${P(v.mid[idx])} ${P(v.upper[idx])}`];
    if (id === 'macd') return v.macd[idx] == null ? null : [id, `${v.macd[idx].toFixed(2)} ${v.signal[idx]?.toFixed(2) ?? ''} ${v.hist[idx]?.toFixed(2) ?? ''}`];
    if (id === 'rsi') return v[idx] == null ? null : [id, v[idx].toFixed(1)];
    return v[idx] == null ? null : [id, P(v[idx])];
  }).filter(Boolean) : [];

  return (
    <div ref={root} className="tvc" style={{ height }}>
      <div className="tvc-top" role="toolbar" aria-label="Chart tools">
        <span className="tvc-sym">{u.code ?? symbol}<span className="xch">{u.exchange}</span></span>
        <Chip label={iv?.label ?? interval} active={false} open={menu === 'interval'} onToggle={() => setMenu(menu === 'interval' ? null : 'interval')} title="Interval">
          <div className="list">{INTERVALS.map((it) => <button key={it.id} aria-pressed={it.id === interval} onClick={() => { setChart({ interval: it.id, period: it.period }); setMenu(null); }}><span className={it.id === interval ? 'sel' : ''}>{it.label}</span><span className="muted">{it.period}</span></button>)}</div>
        </Chip>
        <Chip label={TYPES.find((t) => t.id === style)?.label ?? 'Candles'} active={false} open={menu === 'type'} onToggle={() => setMenu(menu === 'type' ? null : 'type')} title="Chart type">
          <div className="list">{TYPES.map((t) => <button key={t.id} aria-pressed={t.id === style} onClick={() => { setChart({ style: t.id }); setMenu(null); }}><span className={t.id === style ? 'sel' : ''}>{t.label}</span></button>)}</div>
        </Chip>
        <Chip label={`Indicators${ids.length ? ` ${ids.length}` : ''}`} active={ids.length > 0} open={menu === 'ind'} onToggle={() => setMenu(menu === 'ind' ? null : 'ind')} title="Indicators">
          <div className="list">
            {INDICATORS.map((it) => (
              <button key={it.id} aria-pressed={indicators.includes(it.id)} disabled={it.intraday && !intraday} onClick={() => toggleIndicator(it.id)} title={it.intraday && !intraday ? 'Intraday only' : undefined}>
                <span className={indicators.includes(it.id) ? 'sel' : ''}>{it.label}</span><span className="muted">{it.kind === 'pane' ? 'pane' : ''}</span>
              </button>
            ))}
          </div>
        </Chip>
        <Chip label={compare ? `vs ${BY_SYMBOL[compare]?.code ?? compare}` : 'Compare'} active={!!compare} open={menu === 'cmp'} onToggle={() => setMenu(menu === 'cmp' ? null : 'cmp')} title="Compare">
          <div className="field"><label htmlFor="cmp-q">Symbol</label><input id="cmp-q" value={cmpText} onChange={(e) => setCmpText(e.target.value)} placeholder="NVDA, RELIANCE…" autoFocus style={{ fontFamily: 'var(--font)' }} /></div>
          <div className="list" style={{ marginTop: 6 }}>
            {cmpHits.map((x) => <button key={x.symbol} onClick={() => { setCompare(x.symbol); setCmpText(''); setMenu(null); }}><span>{x.code ?? x.symbol}</span><span className="muted">{x.name}</span></button>)}
          </div>
          <div className="pop-foot">
            <span className="notice">Both read in percent from the first bar.</span>
            {compare && <button className="linkbtn" onClick={() => { setCompare(null); setMenu(null); }}>Remove</button>}
          </div>
        </Chip>
        <Chip label={`Alert${alerts.length ? ` ${alerts.length}` : ''}`} active={alerts.length > 0} open={menu === 'alert'} onToggle={() => { setAlertText(String((hover?.close ?? s?.last ?? 0).toFixed(2))); setMenu(menu === 'alert' ? null : 'alert'); }} title="Price alert">
          <div className="field"><label htmlFor="al-p">Price, {u.ccy}</label><input id="al-p" inputMode="decimal" value={alertText} onChange={(e) => setAlertText(e.target.value.replace(/[^0-9.]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && createAlert()} autoFocus /></div>
          <div className="pop-foot"><span className="notice">Above or below the last trade, as the price says.</span><button className="btn small primary" onClick={createAlert}>Create</button></div>
          {alerts.length > 0 && (
            <div className="list" style={{ marginTop: 8 }}>
              {alerts.map((al) => <button key={al.id} onClick={() => removeAlert(al.id)} title="Remove"><span className="num">{al.kind} {P(al.value)}</span><span className="muted">remove</span></button>)}
            </div>
          )}
        </Chip>
        <span style={{ flex: 1 }} />
        {feed.loading && <span className="notice">Loading…</span>}
        {feed.error && <span className="error" title={feed.error}>{feed.error.length > 48 ? 'No bars at this interval' : feed.error}</span>}
        {quote && (
          <span className="tob-mini">
            <button type="button" onClick={() => trade('sell', quote.bid)} title="Sell limit at the bid">SELL {P(quote.bid)}</button>
            <span className="spread">{P(quote.spread)}</span>
            <button type="button" onClick={() => trade('buy', quote.ask)} title="Buy limit at the ask">BUY {P(quote.ask)}</button>
          </span>
        )}
        <button type="button" className="tvc-icon" onClick={snapshot} title="Save a snapshot"><IconCamera /></button>
        <button type="button" className="tvc-icon" onClick={fullscreen} title="Fullscreen"><IconExpand /></button>
      </div>

      <div className="tvc-mid">
        <div className="tvc-rail" role="toolbar" aria-label="Drawing tools">
          {RAIL.map((g) => {
            const active = g.items.some(([id]) => id === tool);
            return (
              <span key={g.id} className="chip-wrap">
                <button type="button" aria-pressed={active} aria-haspopup="menu" onClick={() => setRailMenu(railMenu === g.id ? null : g.id)} title={g.title}><g.Icon /></button>
                {railMenu === g.id && (
                  <div className="pop right" role="menu" aria-label={g.title}>
                    <div className="list">
                      {g.items.map(([id, label]) => <button key={id} role="menuitem" aria-pressed={tool === id} onClick={() => { setTool(id); setPending([]); setRailMenu(null); }}><span className={tool === id ? 'sel' : ''}>{label}</span><span className="muted">{TOOLS[id] > 1 ? `${TOOLS[id]} clicks` : TOOLS[id] === 1 ? '1 click' : id === 'brush' ? 'drag' : ''}</span></button>)}
                    </div>
                    {g.id === 'notes' && <div className="pop-opts" style={{ marginTop: 8 }}>{ICONS.map((ic) => <button key={ic} className={`chip ${icon === ic ? 'on' : ''}`} onClick={() => { setIcon(ic); setTool('icon'); setPending([]); setRailMenu(null); }}>{ic}</button>)}</div>}
                  </div>
                )}
              </span>
            );
          })}
          <span className="tvc-rail-sep" />
          <button type="button" aria-pressed={magnet} onClick={() => setMagnet(!magnet)} title="Magnet: snap to the open, high, low or close"><IconMagnet /></button>
          <button type="button" aria-pressed={keep} onClick={() => setKeep(!keep)} title="Keep drawing with the same tool"><IconKeep /></button>
          <button type="button" aria-pressed={hidden} onClick={() => setHidden(!hidden)} title={hidden ? 'Show drawings' : 'Hide drawings'}><IconEye /></button>
          <button type="button" onClick={() => removeLastDrawing(symbol)} disabled={!drawings.length} title="Remove the last drawing"><IconUndo /></button>
          <button type="button" onClick={() => clearDrawings(symbol)} disabled={!drawings.length} title="Remove all drawings"><IconTrash /></button>
        </div>
        <div className={`tvc-plot ${tool !== 'cross' && tool !== 'arrow' ? 'tool-draw' : ''}`} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div ref={box} className="lwc-box" />
          {shown && (
            <div className="chart-ohlc num" aria-live="off">
              <div className="row">
                <span className="muted">{when(shown.time, intraday)}</span>
                {shown.open != null ? (
                  <>
                    <span><span className="muted">O </span>{P(shown.open)}</span>
                    <span><span className="muted">H </span>{P(shown.high)}</span>
                    <span><span className="muted">L </span>{P(shown.low)}</span>
                    <span><span className="muted">C </span>{P(shown.close)}</span>
                  </>
                ) : <span>{P(shown.value)}</span>}
                {change != null && <span className={change > 0 ? 'pos' : change < 0 ? 'neg' : ''}>{pct(change)}</span>}
                {shown.volume ? <span><span className="muted">Vol </span>{vol(shown.volume)}</span> : null}
              </div>
              {legendVals.length > 0 && <div className="row">{legendVals.map(([id, v]) => <span key={id}><span className="muted">{SHORT[id] ?? id} </span>{v}</span>)}</div>}
              {tool !== 'cross' && tool !== 'arrow' && (
                <div className="row"><span className="muted">{TOOL_LABEL[tool]}: {tool === 'brush' ? 'drag on the chart' : pending.length ? `${TOOLS[tool] - pending.length} more click${TOOLS[tool] - pending.length > 1 ? 's' : ''}` : TOOLS[tool] > 1 ? `click ${TOOLS[tool]} points` : 'click a point'}{magnet ? ', snapping to the bar' : ''}. Esc cancels.</span></div>
              )}
            </div>
          )}
          {!data?.length && !feed.loading && <div className="empty" style={{ position: 'absolute', left: 12, top: 12, right: 12 }}>{feed.error ?? 'No bars yet.'}</div>}
        </div>
      </div>

      <div className="tvc-bottom">
        {RANGES.map((r) => <button key={r.id} type="button" className="rangebtn" aria-pressed={r.interval === interval && r.period === period} onClick={() => setChart({ interval: r.interval, period: r.period })}>{r.id}</button>)}
        <span style={{ flex: 1 }} />
        {doc && <span className="legend" style={{ gap: 10, marginRight: 8 }}><span><i className="dash" />Kronos median</span><span><i className="band" />10th to 90th pct</span></span>}
        <span className="muted num">{mk.tzShort}</span>
        <button type="button" className="rangebtn" aria-pressed={log && !compare} onClick={() => setChart({ log: !log })} title="Logarithmic price scale">log</button>
        <span className="muted source" style={{ fontSize: 11 }}>{feed.source === 'live' ? 'Yahoo Finance, delayed' : 'Simulated'}</span>
      </div>
    </div>
  );
}
