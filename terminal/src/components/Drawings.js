// Every drawing on a chart, rendered by one Lightweight Charts series primitive: trend lines, rays,
// horizontal and vertical lines, Fibonacci retracements, long and short positions, rectangles,
// brush strokes, text, icons, and the measure box. Coordinates come from the chart's scales at draw
// time, so drawings follow zoom and pan, and a point between bars (or on another interval) is placed
// by interpolating the bar times it falls between.
export const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

const rgba = (hex, a) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

export class Drawings {
  constructor(theme, formatPrice) {
    this._theme = theme;
    this._P = formatPrice;
    this._items = [];
    this._preview = null;
    this._hidden = false;
    this._times = [];
    this._view = { zOrder: () => 'top', renderer: () => ({ draw: (target) => this._draw(target) }) };
  }

  attached({ chart, series, requestUpdate }) {
    this._chart = chart;
    this._series = series;
    this._requestUpdate = requestUpdate;
  }

  detached() {
    this._chart = null;
    this._series = null;
  }

  setBars(times) { this._times = times; }
  set(items) { this._items = items; this._requestUpdate?.(); }
  setPreview(item) { this._preview = item; this._requestUpdate?.(); }
  setHidden(hidden) { this._hidden = hidden; this._requestUpdate?.(); }
  updateAllViews() {}
  paneViews() { return [this._view]; }

  /** A time to an x, through the scale when the bar exists, between bars otherwise. */
  x(time) {
    const ts = this._chart.timeScale();
    let x = ts.timeToCoordinate(time);
    if (x != null) return x;
    const t = this._times;
    if (!t.length) return null;
    let lo = 0;
    let hi = t.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (t[mid] <= time) lo = mid; else hi = mid - 1; }
    if (time < t[0]) return null;
    const step = t.length > 1 ? t[lo] - t[lo - 1 >= 0 ? lo - 1 : 0] || (t[1] - t[0]) : 1;
    const next = t[lo + 1] ?? t[lo] + step;
    const frac = next > t[lo] ? (time - t[lo]) / (next - t[lo]) : 0;
    return ts.logicalToCoordinate(lo + frac);
  }

  y(price) { return this._series.priceToCoordinate(price); }

  _pt(p) {
    const x = p.time == null ? null : this.x(p.time);
    const y = this.y(p.price);
    return { x, y };
  }

  _draw(target) {
    if (!this._chart || !this._series) return;
    const items = [...(this._hidden ? [] : this._items), ...(this._preview ? [this._preview] : [])];
    if (!items.length) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      for (const d of items) {
        ctx.save();
        ctx.globalAlpha = d === this._preview ? 0.7 : 1;
        ctx.lineWidth = 1;
        ctx.font = '11px "IBM Plex Mono", monospace';
        try { this._one(ctx, d, mediaSize.width, mediaSize.height); } catch { /* a point off the scale draws nothing */ }
        ctx.restore();
      }
    });
  }

  _label(ctx, text, x, y, align = 'left') {
    const w = ctx.measureText(text).width + 8;
    const left = align === 'right' ? x - w : x;
    ctx.fillStyle = rgba(this._theme.tag, 0.92);
    ctx.fillRect(left, y - 8, w, 16);
    ctx.fillStyle = this._theme.text;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, left + 4, y);
  }

  _line(ctx, x1, y1, x2, y2, color, dash) {
    ctx.beginPath();
    ctx.setLineDash(dash ?? []);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _one(ctx, d, W, H) {
    const T = this._theme;
    const pts = (d.points ?? []).map((p) => this._pt(p));
    const [a, b] = pts;
    switch (d.type) {
      case 'trend':
      case 'ray':
      case 'extended': {
        if (!a || !b || a.x == null || b.x == null || a.y == null || b.y == null) return;
        let { x: x1, y: y1 } = a;
        let { x: x2, y: y2 } = b;
        if (d.type !== 'trend' && x2 !== x1) {
          const k = (y2 - y1) / (x2 - x1);
          if (d.type === 'extended') { y1 = y1 + (0 - x1) * k; x1 = 0; }
          y2 = y2 + (W - x2) * k; x2 = W;
        }
        this._line(ctx, x1, y1, x2, y2, T.text);
        for (const p of [a, b]) { ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fillStyle = T.text; ctx.fill(); }
        return;
      }
      case 'hline':
      case 'hray': {
        if (!a || a.y == null) return;
        const x0 = d.type === 'hray' && a.x != null ? a.x : 0;
        this._line(ctx, x0, a.y, W, a.y, T.text);
        this._label(ctx, this._P(d.points[0].price), W - 4, a.y, 'right');
        return;
      }
      case 'vline': {
        if (!a || a.x == null) return;
        this._line(ctx, a.x, 0, a.x, H, T.text);
        return;
      }
      case 'fib': {
        if (!a || !b || a.x == null || b.x == null) return;
        const pa = d.points[0].price;
        const pb = d.points[1].price;
        const x0 = Math.min(a.x, b.x);
        let prevY = null;
        FIB.forEach((r, i) => {
          const price = pb + (pa - pb) * r;
          const y = this.y(price);
          if (y == null) return;
          if (prevY != null && i % 2) { ctx.fillStyle = rgba(T.text, 0.04); ctx.fillRect(x0, Math.min(y, prevY), W - x0, Math.abs(y - prevY)); }
          this._line(ctx, x0, y, W, y, r === 0 || r === 1 ? T.text : T.muted, r === 0 || r === 1 ? [] : [3, 3]);
          this._label(ctx, `${r.toFixed(3)}  ${this._P(price)}`, x0 + 4, y - 9);
          prevY = y;
        });
        this._line(ctx, a.x, a.y, b.x, b.y, T.muted, [2, 4]);
        return;
      }
      case 'long':
      case 'short': {
        if (!a || !b || a.x == null || a.y == null) return;
        const entry = d.points[0].price;
        const stop = d.points[1].price;
        const rr = d.rr ?? 2;
        const target = entry + (entry - stop) * rr;
        const yE = this.y(entry);
        const yS = this.y(stop);
        const yT = this.y(target);
        if (yE == null || yS == null || yT == null) return;
        const x0 = Math.min(a.x, b.x ?? a.x);
        const x1 = Math.max(a.x, b.x ?? a.x, x0 + 120);
        ctx.fillStyle = rgba(T.positive, 0.14);
        ctx.fillRect(x0, Math.min(yE, yT), x1 - x0, Math.abs(yT - yE));
        ctx.fillStyle = rgba(T.negative, 0.14);
        ctx.fillRect(x0, Math.min(yE, yS), x1 - x0, Math.abs(yS - yE));
        this._line(ctx, x0, yE, x1, yE, T.text);
        this._line(ctx, x0, yT, x1, yT, T.positive);
        this._line(ctx, x0, yS, x1, yS, T.negative);
        const pct = (v) => `${((v / entry - 1) * 100).toFixed(2)}%`;
        this._label(ctx, `Target ${this._P(target)}  ${pct(target)}  R/R ${rr.toFixed(1)}`, x0 + 4, yT + (yT < yE ? -9 : 9));
        this._label(ctx, `Entry ${this._P(entry)}`, x0 + 4, yE);
        this._label(ctx, `Stop ${this._P(stop)}  ${pct(stop)}`, x0 + 4, yS + (yS > yE ? 9 : -9));
        return;
      }
      case 'rect': {
        if (!a || !b || a.x == null || b.x == null || a.y == null || b.y == null) return;
        const x0 = Math.min(a.x, b.x);
        const y0 = Math.min(a.y, b.y);
        ctx.fillStyle = rgba(T.accent, 0.1);
        ctx.fillRect(x0, y0, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.strokeStyle = T.accent;
        ctx.strokeRect(x0, y0, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        return;
      }
      case 'brush': {
        const ok = pts.filter((p) => p.x != null && p.y != null);
        if (ok.length < 2) return;
        ctx.beginPath();
        ok.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.strokeStyle = T.warning;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.stroke();
        return;
      }
      case 'text': {
        if (!a || a.x == null || a.y == null) return;
        ctx.font = '12px "Public Sans", sans-serif';
        this._label(ctx, d.text ?? '', a.x, a.y);
        return;
      }
      case 'icon': {
        if (!a || a.x == null || a.y == null) return;
        ctx.font = '20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.text ?? '', a.x, a.y);
        return;
      }
      case 'measure': {
        if (!a || !b || a.x == null || b.x == null || a.y == null || b.y == null) return;
        const x0 = Math.min(a.x, b.x);
        const y0 = Math.min(a.y, b.y);
        const up = d.points[1].price >= d.points[0].price;
        ctx.fillStyle = rgba(up ? T.positive : T.negative, 0.12);
        ctx.fillRect(x0, y0, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.strokeStyle = up ? T.positive : T.negative;
        ctx.strokeRect(x0, y0, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        const dp = d.points[1].price - d.points[0].price;
        const bars = Math.round(Math.abs(this._chart.timeScale().coordinateToLogical(b.x) - this._chart.timeScale().coordinateToLogical(a.x)));
        const secs = Math.abs(d.points[1].time - d.points[0].time);
        const span = secs >= 86400 * 2 ? `${Math.round(secs / 86400)}d` : secs >= 3600 ? `${Math.round(secs / 3600)}h` : `${Math.round(secs / 60)}m`;
        this._label(ctx, `${dp >= 0 ? '+' : ''}${this._P(dp)}  ${((dp / d.points[0].price) * 100).toFixed(2)}%`, x0 + 4, y0 + 10);
        this._label(ctx, `${bars} bars  ${span}`, x0 + 4, y0 + 28);
        return;
      }
      default:
    }
  }
}
