// A filled band between two price paths, drawn behind the series it is attached to
// (a Lightweight Charts series primitive). Used for the projection's 10th to 90th percentile.
export class BandPrimitive {
  constructor(fill) {
    this._fill = fill;
    this._days = [];
    this._view = { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this._draw(target) }) };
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

  /** days: [{ time, lo, hi }] in chart time. */
  setData(days) {
    this._days = days;
    this._requestUpdate?.();
  }

  updateAllViews() {}

  paneViews() {
    return [this._view];
  }

  _draw(target) {
    if (!this._chart || !this._series || this._days.length < 2) return;
    const ts = this._chart.timeScale();
    const pts = this._days
      .map((d) => ({ x: ts.timeToCoordinate(d.time), hi: this._series.priceToCoordinate(d.hi), lo: this._series.priceToCoordinate(d.lo) }))
      .filter((p) => p.x != null && p.hi != null && p.lo != null);
    if (pts.length < 2) return;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.hi) : ctx.moveTo(p.x, p.hi)));
      for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].lo);
      ctx.closePath();
      ctx.fillStyle = this._fill;
      ctx.fill();
    });
  }
}
