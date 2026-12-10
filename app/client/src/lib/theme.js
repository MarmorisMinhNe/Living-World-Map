import * as d3 from 'd3';
import FLAG_PALETTE from '../data/flag-palette.json';
import { fmtBig, hash, num } from './util.js';

/* ---------- region colours (the default view) ---------- */
const REGION_HSL = { Africa: [30, 60, 66], Americas: [96, 36, 63], Asia: [45, 62, 70], Europe: [162, 28, 63], Oceania: [14, 48, 70], Antarctic: [200, 10, 85] };
export const regionColor = (region, key) => { const [h, s, l] = REGION_HSL[region] || [38, 18, 72]; return `hsl(${h},${s}%,${l + hash(key) * 10 - 5}%)`; };
export const NO_DATA = '#8d969c';

/* ---------- flag colours: every country gets its own palette, with no hand design ---------- */
/* Measured from the flag images by area (scripts/build-flag-palette.cjs): { ISO3: [[hex, share], ...] } */
const HEX = /^#[0-9a-f]{6}$/i;
const chromatic = (c) => { const h = d3.hsl(c); return Number.isFinite(h.s) && h.s > 0.25 && h.l > 0.12 && h.l < 0.9; };

/** The flag's three main colours, biggest area first. */
export function flagPalette(iso3) {
  return (FLAG_PALETTE[iso3] || []).filter(([c]) => HEX.test(c)).slice(0, 3);
}
/** The colour that represents the country: its biggest coloured (not white or black) area, or null. */
export function accentOf(iso3) {
  const p = flagPalette(iso3).find(([c]) => chromatic(c));
  return p ? p[0] : null;
}
/** A flag colour made readable on a dark panel: dark colours are lifted, black becomes a soft grey. */
export function readableOnDark(c) {
  const h = d3.hsl(c);
  /* white and black stripes stay neutral: white as is, black as a soft grey */
  if (!Number.isFinite(h.s) || h.s < 0.15 || h.l > 0.9 || h.l < 0.08) return h.l > 0.5 ? '#f2f4f5' : '#b9c0c6';
  if (h.l < 0.6) h.l = 0.64;
  if (h.l > 0.82) h.l = 0.82;
  return h.formatHex();
}
/** The accent as a fill on the globe: calmer than the raw flag colour. */
export function globeFill(iso3) {
  const a = accentOf(iso3);
  if (!a) return null;
  const h = d3.hsl(a);
  h.s = Math.min(h.s, 0.68);
  h.l = Math.min(Math.max(h.l, 0.5), 0.6);
  return h.formatHex();
}
/** Dark or light text, whichever reads better on colour c. */
export const textOn = (c) => (d3.hsl(c).l > 0.6 || (d3.lab(c).l > 62) ? '#10161c' : '#ffffff');

/**
 * A whole panel colour scheme from the flag's three main colours. Backgrounds are deep tints of the main
 * colour so white text keeps its contrast; the three colours become the accents.
 * Returns CSS custom properties, or null for an unknown flag (the panel keeps its default navy).
 */
export function panelTheme(iso3) {
  const pal = flagPalette(iso3);
  if (!pal.length) return null;
  const main = pal.find(([c]) => chromatic(c))?.[0];
  const base = main ? d3.hsl(main) : d3.hsl(210, 0.45, 0.5); // only white and black: keep the navy hue
  const hue = Number.isFinite(base.h) ? base.h : 210;
  const sat = Math.min(Math.max(base.s, 0.3), 0.55);
  const tone = (s, l) => d3.hsl(hue, s, l).formatHex();
  const accents = pal.map(([c]) => readableOnDark(c));
  while (accents.length < 3) accents.push(accents[accents.length - 1] || '#ffd25c');
  /* put the most colourful accent first; it marks buttons and the trend lines */
  const order = accents.map((c, i) => ({ c, i, v: chromatic(pal[i]?.[0] || c) ? 1 : 0 })).sort((a, b) => b.v - a.v || a.i - b.i).map((x) => x.c);
  return {
    '--panel': tone(sat * 0.75, 0.105),
    '--panel-top': tone(sat, 0.19),
    '--chip': tone(sat * 0.6, 0.165),
    '--line': tone(sat * 0.55, 0.25),
    '--mute': tone(0.22, 0.74),
    '--ink': tone(0.3, 0.96),
    '--accent': order[0],
    '--accent2': order[1],
    '--accent3': order[2],
  };
}
/** The three flag colours, in proportion to their area, for the stripe across the panel header. */
export function flagBand(iso3) {
  const pal = flagPalette(iso3);
  const total = pal.reduce((t, [, s]) => t + s, 0) || 1;
  let at = 0;
  return pal.map(([c, s]) => { const from = at; at += (s / total) * 100; return `${c} ${from.toFixed(1)}% ${at.toFixed(1)}%`; }).join(',');
}

/* ---------- colour the globe by a statistic ---------- */
const money = (v) => `$${v >= 1000 ? `${num(v / 1000, 0)}k` : num(v)}`;
export const MEASURES = {
  region: { label: 'Regions' },
  pop: {
    label: 'Population', key: 'pop',
    thresholds: [1e6, 5e6, 2e7, 5e7, 1e8, 3e8], colors: d3.schemeYlOrRd[7],
    fmt: (v) => fmtBig(v), short: (v) => (v >= 1e9 ? `${v / 1e9}B` : v >= 1e6 ? `${v / 1e6}M` : `${v / 1e3}k`),
  },
  gdppc: {
    label: 'Wealth (GDP per person)', key: 'gdppc',
    thresholds: [1000, 3000, 7000, 15000, 30000, 60000], colors: d3.schemeYlGn[7],
    fmt: (v) => `$${num(v)} per person`, short: money,
  },
  life: {
    label: 'Life expectancy', key: 'life',
    thresholds: [60, 65, 70, 75, 78, 82], colors: d3.schemeRdYlGn[7],
    fmt: (v) => `${num(v, 1)} years`, short: (v) => `${v}`,
  },
  infl: {
    label: 'Inflation', key: 'infl',
    thresholds: [0, 2, 5, 10, 20, 50], colors: d3.schemeOrRd[7],
    fmt: (v) => `${num(v, 1)}% a year`, short: (v) => `${v}%`,
  },
  urban: {
    label: 'Living in cities', key: 'urban',
    thresholds: [20, 35, 50, 65, 80, 90], colors: d3.schemePuBu[7],
    fmt: (v) => `${num(v, 0)}% in cities`, short: (v) => `${v}%`,
  },
};

export function colorFor(measure, rec) {
  return colorForValue(measure, rec?.stats?.[MEASURES[measure].key]?.[0]);
}
export function colorForValue(measure, v) {
  const m = MEASURES[measure];
  if (v == null || !Number.isFinite(v)) return NO_DATA;
  return d3.scaleThreshold().domain(m.thresholds).range(m.colors)(v);
}

/** Legend rows: [{ color, label }], lowest first, plus a "no data" row. */
export function legendFor(measure) {
  const m = MEASURES[measure];
  if (!m.thresholds) return [];
  const t = m.thresholds;
  const rows = m.colors.map((color, i) => ({
    color,
    label: i === 0 ? `under ${m.short(t[0])}` : i === t.length ? `${m.short(t[t.length - 1])} and up` : `${m.short(t[i - 1])} to ${m.short(t[i])}`,
  }));
  return [...rows, { color: NO_DATA, label: 'no data' }];
}

/* ---------- formatting every statistic the same way everywhere ---------- */
export const STATS = [
  { key: 'pop', label: 'Population' },
  { key: 'gdp', label: 'GDP' },
  { key: 'gdppc', label: 'GDP per person' },
  { key: 'life', label: 'Life expectancy' },
  { key: 'infl', label: 'Inflation' },
  { key: 'urban', label: 'Living in cities' },
];
/** Short value for a statistic, as shown on cards and charts. */
export function fmtStat(key, v) {
  if (v == null || !Number.isFinite(v)) return 'No data';
  if (key === 'pop') return fmtBig(v);
  if (key === 'gdp') return `$${fmtBig(v)}`;
  if (key === 'gdppc') return `$${num(v)}`;
  if (key === 'life') return `${num(v, 1)} yrs`;
  if (key === 'infl') return `${num(v, 1)}%`;
  if (key === 'urban') return `${num(v, 0)}%`;
  return num(v);
}

/** The two countries in a comparison: fixed colours, checked for colour-blind separation on the dark panel. */
export const COMPARE = ['#c99412', '#3d9be0'];

/** Region legend rows. */
export const REGIONS = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].map((r) => ({ color: regionColor(r, ''), label: r }));
