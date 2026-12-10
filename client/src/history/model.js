/*
 * The sums behind History mode, with no drawing in them (the tests check these).
 * Years are whole numbers, negative for BC. There is no year 0 in history, but the data uses it as 1 BC.
 */

/** "753 BC", "117 AD". */
export const fmtYear = (y) => (y < 0 ? `${-y} BC` : y === 0 ? '1 BC' : `${y} AD`);
export const fmtSpan = (a, b) => (a < 0 && b < 0 ? `${-a}–${-b} BC` : a >= 0 && b >= 0 ? `${a}–${b} AD` : `${fmtYear(a)} – ${fmtYear(b)}`);

/** The border snapshot in force in a year, or null in a gap (or outside the data). */
export function snapshotAt(borders, year) {
  const list = borders?.snapshots;
  if (!list?.length) return null;
  let lo = 0, hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, s = list[mid];
    if (year < s.from) hi = mid - 1;
    else if (year > s.to) lo = mid + 1;
    else return s;
  }
  return null;
}

/**
 * The slider runs from 0 to 1000. Rome's main story (753 BC to 476 AD) gets most of it; the long epilogue
 * (476 to 1453) is squeezed into the end, or it would take two thirds of the bar.
 * segments: [{ from, to, share }] with shares adding up to 1.
 */
export function makeScale(segments) {
  const total = 1000;
  let at = 0;
  const segs = segments.map((s) => { const x0 = at; at += s.share * total; return { ...s, x0, x1: at }; });
  return {
    toX(year) {
      const s = segs.find((g) => year <= g.to) || segs[segs.length - 1];
      const y = Math.min(Math.max(year, s.from), s.to);
      return s.x0 + ((y - s.from) / (s.to - s.from || 1)) * (s.x1 - s.x0);
    },
    toYear(x) {
      const s = segs.find((g) => x <= g.x1) || segs[segs.length - 1];
      return Math.round(s.from + ((Math.min(Math.max(x, s.x0), s.x1) - s.x0) / (s.x1 - s.x0 || 1)) * (s.to - s.from));
    },
    segments: segs,
  };
}

/** The era a year falls in (the last era whose start is not after it). */
export function eraAt(eras, year) {
  let e = eras[0];
  for (const x of eras) if (year >= x.from) e = x;
  return e;
}

/**
 * Turn measured shares into honest ranges. A border drawn from old sources may be off by a fair bit, so each
 * share widens by the era's margin (say ±15 points). Small shares widen less, in proportion (a sliver of 1%
 * becomes "up to 2%", not "up to 16%"). A hand-set range in `fixed` wins over the measured one.
 * Returns [{ id, share, low, high }] sorted by share, leaving out what is surely under `min`.
 */
export function coverRanges(cover, margin, fixed = {}, min = 0.005) {
  const out = [];
  for (const [id, share] of Object.entries(cover || {})) {
    const f = fixed[id];
    const d = margin * Math.min(1, Math.max(share, 0.02) * 2);
    const low = f ? f[0] : Math.max(0, share - d);
    const high = f ? f[1] : Math.min(1, share + d);
    if (high < min) continue;
    out.push({ id, share: f ? (f[0] + f[1]) / 2 : share, low, high });
  }
  for (const [id, f] of Object.entries(fixed)) if (!(id in (cover || {})) && f[1] >= min) out.push({ id, share: (f[0] + f[1]) / 2, low: f[0], high: f[1] });
  return out.sort((a, b) => b.share - a.share);
}

/** People living on that land today: low and high sums of population × share. Countries with no figure are skipped. */
export function peopleRange(ranges, popOf) {
  let low = 0, high = 0, known = 0;
  for (const r of ranges) {
    const p = popOf(r.id);
    if (!p) continue;
    known++;
    low += p * r.low; high += p * r.high;
  }
  return known ? { low, high, known } : null;
}

/** "70–90%", "100%", "up to 10%". */
export function fmtShare(low, high) {
  const a = Math.round(low * 100), b = Math.round(high * 100);
  if (a === b) return `${a}%`;
  if (a === 0) return `up to ${b}%`;
  return `${a}–${b}%`;
}

/** "350 million", "1.2 billion", "45,000": people counts without false precision. */
export function fmtPeople(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')} billion`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} million`;
  return Math.round(n).toLocaleString('en-US');
}

/** Round to 2 significant figures, so ranges don't pretend to be exact: 437,812,000 -> 440,000,000. */
export const rough = (n) => { if (!n) return 0; const p = 10 ** (Math.floor(Math.log10(Math.abs(n))) - 1); return Math.round(n / p) * p; };

/** The ruler (or rulers) of a year from a list of { name, from, to, side? }. */
export const rulersAt = (rulers, year) => rulers.filter((r) => r.from <= year && year <= r.to);

/** Story order: each era, then the events inside it by year. */
export function storyStops(eras, events) {
  const stops = [];
  for (const e of eras) {
    stops.push({ kind: 'era', id: e.id, year: e.year, era: e.id });
    for (const ev of events.filter((x) => x.era === e.id).sort((a, b) => a.year - b.year)) stops.push({ kind: 'event', id: ev.id, year: ev.year, era: e.id });
  }
  return stops;
}
