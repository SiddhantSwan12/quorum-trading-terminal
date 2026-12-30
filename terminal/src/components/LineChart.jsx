// One line, a scale and dates. Y ticks on the right in their own lane, 4–6 round steps with the
// top tick above the maximum; flat x labels on one step; a dashed reference line where it matters;
// an optional volume strip under the price in a neutral grey.
import { useLayoutEffect, useRef, useState } from 'react';

function niceStep(span, target) {
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return m * mag;
}

export function niceTicks(min, max, target = 4) {
  if (min === max) { min -= 1; max += 1; }
  const step = niceStep(max - min, target);
  let lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (hi <= max) hi += step; // keep the line off the top edge
  if (lo >= min) lo -= step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { lo, hi, ticks, step };
}

/** Drop x labels that would sit closer than 64px to the one kept before them. */
function thin(ticks, X) {
  const out = [];
  let last = -Infinity;
  for (const t of ticks) {
    const x = X(t.x);
    if (x - last >= 64) { out.push(t); last = x; }
  }
  return out;
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/**
 * series: [{ points: [{x, v, vol?}], stroke, width, dash, name, fill }]
 * domain: [x0, x1]; xTicks: [{x, label}]; yFormat(v); reference: {v, label}; tip(point) -> string
 * volume: draw series[0].points' vol as a strip under the price.
 */
export default function LineChart({ series, domain, xTicks = [], yFormat = (v) => v.toFixed(2), reference: refLine, height = 220, lastTag = true, tip, yTarget = 4, label, volume = false, volFormat }) {
  const [box, width] = useWidth();
  const [hover, setHover] = useState(null);
  const lane = 68;
  const padTop = refLine ? 18 : 10;
  const padBottom = 22;
  const volH = volume ? 44 : 0;
  const w = Math.max(0, width - lane);
  const plotBottom = height - padBottom - volH - (volume ? 8 : 0);
  const h = plotBottom - padTop;

  const all = series.flatMap((s) => s.points.map((p) => p.v));
  if (refLine) all.push(refLine.v);
  const { lo, hi, ticks } = niceTicks(Math.min(...all), Math.max(...all), yTarget);
  const X = (x) => ((x - domain[0]) / (domain[1] - domain[0] || 1)) * w;
  const Y = (v) => padTop + (1 - (v - lo) / (hi - lo)) * h;

  const main = series[0].points;
  const last = main[main.length - 1];
  const maxVol = volume ? Math.max(1, ...main.map((p) => p.vol ?? 0)) : 1;
  const volTop = plotBottom + 8;
  const VY = (v) => volTop + volH - (v / maxVol) * volH;
  const barW = volume && main.length > 1 ? Math.max(1, (w / (domain[1] - domain[0])) * ((main[main.length - 1].x - main[0].x) / (main.length - 1)) - 1) : 1;

  function onMove(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const x = domain[0] + (px / w) * (domain[1] - domain[0]);
    let best = main[0];
    for (const p of main) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
    setHover(best);
  }

  const path = (pts) => pts.map((p) => `${X(p.x).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');

  return (
    <div className="chart" ref={box} style={{ height }} role="img" aria-label={label}>
      {width > 0 && (
        <svg width={width} height={height}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={w} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" strokeWidth="1" />
              {!(lastTag && last && Math.abs(Y(t) - Y(last.v)) < 14) && <text x={w + 8} y={Y(t) + 4}>{yFormat(t)}</text>}
            </g>
          ))}
          {thin(xTicks, X).map((t, i) => {
            const x = X(t.x);
            const anchor = i === 0 && x < 30 ? 'start' : x > w - 30 ? 'end' : 'middle';
            return <text key={t.x} x={x} y={height - 6} textAnchor={anchor}>{t.label}</text>;
          })}
          {refLine && (
            <g>
              <line x1={0} x2={w} y1={Y(refLine.v)} y2={Y(refLine.v)} stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" opacity="0.7" />
              <text x={4} y={Y(refLine.v) - 5}>{`${refLine.label} ${yFormat(refLine.v)}`}</text>
            </g>
          )}
          {volume && main.map((p, i) => (p.vol ? (
            <rect key={i} x={X(p.x) - barW} y={VY(p.vol)} width={barW} height={volTop + volH - VY(p.vol)} fill="var(--bar)" />
          ) : null))}
          {volume && <text x={w + 8} y={volTop + volH - 2}>{volFormat ? volFormat(maxVol) : maxVol}</text>}
          {series.map((s, i) => (
            <g key={s.name ?? i}>
              {s.fill && s.points.length > 1 && (
                <polygon
                  fill={s.stroke ?? 'var(--accent)'}
                  opacity="0.09"
                  points={`${X(s.points[0].x).toFixed(1)},${plotBottom} ${path(s.points)} ${X(s.points[s.points.length - 1].x).toFixed(1)},${plotBottom}`}
                />
              )}
              <polyline
                fill="none"
                stroke={s.stroke ?? 'var(--accent)'}
                strokeWidth={s.width ?? 1.5}
                strokeDasharray={s.dash}
                strokeLinejoin="round"
                points={path(s.points)}
              />
            </g>
          ))}
          {lastTag && last && (
            <g>
              <rect x={w + 2} y={Y(last.v) - 9} width={lane - 4} height={18} rx="3" fill="var(--tag)" />
              <text x={w + 8} y={Y(last.v) + 4} style={{ fill: 'var(--text)' }}>{yFormat(last.v)}</text>
            </g>
          )}
          {hover && (
            <g>
              <line x1={X(hover.x)} x2={X(hover.x)} y1={padTop} y2={volTop + volH} stroke="var(--control)" strokeWidth="1" />
              <circle cx={X(hover.x)} cy={Y(hover.v)} r="3" fill="var(--text)" />
            </g>
          )}
          <rect x={0} y={0} width={w} height={height} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </svg>
      )}
      {hover && tip && (
        <div className="chart-tip num" style={{ left: Math.min(Math.max(X(hover.x) - 70, 0), Math.max(w - 190, 0)), top: 0 }}>
          {tip(hover)}
        </div>
      )}
    </div>
  );
}
