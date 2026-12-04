import { esc } from '../lib/util.js';

/*
 * Small line charts for the panel, as SVG strings. One y-scale per chart; in a comparison both countries
 * share it, so the lines are honest about size. Hover is handled by the panel through data attributes.
 */
const W = 172, H = 64, PAD = { l: 2, r: 2, t: 6, b: 4 };

/** series: [{ points: [[year, value]...], color }]. Returns { svg, years: [min,max], scale } or null. */
export function lineChart(series, { w = W, h = H } = {}) {
  const usable = series.filter((s) => s.points && s.points.length >= 2);
  if (!usable.length) return null;
  const all = usable.flatMap((s) => s.points);
  const x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0]));
  let y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const pad = (y1 - y0) * 0.08; y0 -= pad; y1 += pad;
  const sx = (x) => PAD.l + ((x - x0) / Math.max(1, x1 - x0)) * (w - PAD.l - PAD.r);
  const sy = (y) => h - PAD.b - ((y - y0) / (y1 - y0)) * (h - PAD.t - PAD.b);
  const zero = y0 < 0 && y1 > 0 ? `<line class="zero" x1="0" x2="${w}" y1="${sy(0).toFixed(1)}" y2="${sy(0).toFixed(1)}"/>` : '';
  const lines = usable.map((s) => {
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`).join('');
    const area = usable.length === 1 ? `<path class="area" d="${d}L${sx(s.points.at(-1)[0]).toFixed(1)} ${h}L${sx(s.points[0][0]).toFixed(1)} ${h}Z" fill="${esc(s.color)}"/>` : '';
    const last = s.points.at(-1);
    return `${area}<path class="ln" d="${d}" stroke="${esc(s.color)}"/><circle class="end" cx="${sx(last[0]).toFixed(1)}" cy="${sy(last[1]).toFixed(1)}" r="3" fill="${esc(s.color)}"/>`;
  }).join('');
  const svg = `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${zero}${lines}<line class="cross" x1="0" x2="0" y1="0" y2="${h}" visibility="hidden"/></svg>`;
  return { svg, x0, x1, sx, sy, w };
}

/** Value of a series at a year, or null. */
export const valueAt = (points, year) => points?.find((p) => p[0] === year)?.[1] ?? null;
