/*
 * Builds the data for the "Nature" highlight: what the land looks like inside each country.
 * Writes client/public/nature/<country key>.json (one small file per country, loaded when it is picked)
 * and client/public/nature/water.json (rivers and lakes for the whole world).
 *
 * Each country is covered with an even scatter of points (about 1,100, sorted north to south). Each point
 * gets a land type from:
 *   - Natural Earth's named regions (mountain ranges, deserts, deltas, plains, tundra), public domain
 *   - the Köppen-Geiger climate map 1986-2010 (Rubel et al. 2016, via the kgcpy package), for forests,
 *     savanna, steppe, taiga and ice where no named region says otherwise
 * plus the names of the biggest regions and the highest peak (Natural Earth elevation points) as labels.
 *
 * Run once: node scripts/build-nature.mjs   (downloads the sources into .cache/nature the first time)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as d3 from 'd3-geo';
import * as topojson from 'topojson-client';
import { PNG } from 'pngjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(root, '.cache/nature');
const outDir = path.join(root, 'client/public/nature');
fs.mkdirSync(cache, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const SOURCES = {
  regions: `${NE}/ne_10m_geography_regions_polys.geojson`,
  peaks: `${NE}/ne_10m_geography_regions_elevation_points.geojson`,
  rivers: `${NE}/ne_50m_rivers_lake_centerlines.geojson`,
  lakes: `${NE}/ne_50m_lakes.geojson`,
  climate: 'https://raw.githubusercontent.com/cwru-sdle/kgcpy/main/kgcpy/kmz_int_reshape.png',
};
async function get(name) {
  const url = SOURCES[name];
  const file = path.join(cache, path.basename(url));
  if (!fs.existsSync(file)) {
    console.log('downloading', url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return file;
}
const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

/* ---------- climate grid: 12960 x 6480 pixels, value = Köppen zone 1..31, 32 = ocean ---------- */
const kg = PNG.sync.read(fs.readFileSync(await get('climate')));
const KW = kg.width, KH = kg.height, kgBytes = kg.data, kgStride = kg.data.length / (KW * KH);
const zoneAt = (lon, lat) => {
  const x = Math.min(KW - 1, Math.max(0, Math.round(((lon + 180) * KW) / 360 - 0.5)));
  const y = Math.min(KH - 1, Math.max(0, Math.round(((90 - lat) * KH) / 180 - 0.5)));
  return kgBytes[(y * KW + x) * kgStride];
};
/** The zone at a point, or the nearest land zone close by (coasts often fall on an ocean pixel). */
function climate(lon, lat) {
  let z = zoneAt(lon, lat);
  for (let r = 1; z === 32 && r <= 12; r++) {
    for (let k = 0; k < 8 && z === 32; k++) {
      const a = (k * Math.PI) / 4;
      const zz = zoneAt(lon + (Math.cos(a) * r) / 36, lat + (Math.sin(a) * r) / 36);
      if (zz !== 32 && zz > 0) z = zz;
    }
  }
  return z;
}

/*
 * Land types, one letter each:
 *  N snowy mountain   M rocky mountain   R rainforest   V savanna   S steppe (dry grass)
 *  D sand desert      K stony cold desert   T broadleaf forest   X mixed forest   C conifer (taiga)
 *  O mediterranean scrub   G fields / plains   W wetland, delta and rice fields   U tundra   I ice
 */
export const TYPES = 'NMRVSDKTXCOGWUI';
function fromClimate(z, lat) {
  if (z === 1 || z === 2) return 'R';
  if (z === 3 || z === 4) return 'V';
  if (z === 5 || z === 6) return 'S';
  if (z === 7) return 'D';
  if (z === 8) return 'K';
  if (z >= 9 && z <= 11) return 'T';
  if (z >= 12 && z <= 14) return 'O';
  if (z >= 15 && z <= 17) return 'T';
  if ([18, 19, 22, 23, 26, 27].includes(z)) return 'X';
  if ([20, 21, 24, 25, 28, 29].includes(z)) return 'C';
  if (z === 30) return 'I';
  if (z === 31) return Math.abs(lat) < 58 ? 'N' : 'U'; // tundra climate away from the poles means high mountains
  const a = Math.abs(lat);
  return a < 15 ? 'R' : a < 35 ? 'S' : a < 55 ? 'X' : a < 66 ? 'C' : 'U';
}
const coldZone = (z) => z >= 18 || z === 8 || z === 6 || z === 11 || z === 14 || z === 17;

/* smooth value noise, to cluster farmland into patches instead of salt and pepper */
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const s = (t) => t * t * (3 - 2 * t);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * s(xf) + (c - a) * s(yf) + (a - b - c + d) * s(xf) * s(yf);
}

/* ---------- named regions ---------- */
const REGION_KIND = {
  'Range/mtn': 'mountains', Foothills: 'hills', Desert: 'desert', Tundra: 'tundra', Delta: 'delta', Wetlands: 'wetland',
  Plain: 'plain', Lowland: 'plain', Basin: 'basin', Valley: 'valley', Plateau: 'plateau', Depression: 'basin',
};
/** d3 wants clockwise outer rings; Natural Earth GeoJSON is the other way round, which d3 reads as "everything but". */
function fixWinding(geom) {
  const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
  const out = polys.map((rings) => {
    const g = { type: 'Polygon', coordinates: rings };
    return d3.geoArea(g) > 2 * Math.PI ? rings.map((r) => r.slice().reverse()) : rings;
  });
  return { type: 'MultiPolygon', coordinates: out };
}
const regions = readJSON(await get('regions')).features
  .filter((f) => REGION_KIND[f.properties.FEATURECLA])
  .map((f) => {
    const geometry = fixWinding(f.geometry);
    return { kind: REGION_KIND[f.properties.FEATURECLA], name: f.properties.NAME_EN || f.properties.NAME, geometry, area: d3.geoArea(geometry), bounds: d3.geoBounds({ type: 'Feature', geometry }) };
  });
const peaks = readJSON(await get('peaks')).features
  .filter((f) => f.properties.featurecla === 'mountain' && f.properties.elevation > 0)
  .map((f) => ({ ll: f.geometry.coordinates, name: f.properties.name_en || f.properties.name, elev: f.properties.elevation }));

const boundsOverlap = (a, b) => {
  const latOk = a[0][1] <= b[1][1] && b[0][1] <= a[1][1];
  if (!latOk) return false;
  const span = (x) => (x[0][0] <= x[1][0] ? [[x[0][0], x[1][0]]] : [[x[0][0], 180], [-180, x[1][0]]]);
  return span(a).some(([a0, a1]) => span(b).some(([b0, b1]) => a0 <= b1 && b0 <= a1));
};
const inBounds = (b, [lon, lat]) => lat >= b[0][1] && lat <= b[1][1] && (b[0][0] <= b[1][0] ? lon >= b[0][0] && lon <= b[1][0] : lon >= b[0][0] || lon <= b[1][0]);

/* ---------- countries (the same 1:50m shapes the globe draws) ---------- */
const topo = readJSON(path.join(root, 'client/public/maps/countries-50m.json'));
const countries = topojson.feature(topo, topo.objects.countries).features.filter((f) => f.id !== '010');
export const natureKey = (f) => `${f.id || 'x'}_${f.properties.name}`.replace(/[^A-Za-z0-9]+/g, '_');

const TARGET = 1100;
const q = (v) => Math.round(v * 100);

/* ---------- rivers and lakes for the whole world ---------- */
const line = (coords) => {
  const flat = [];
  let px = null, py = null;
  for (const [x, y] of coords) { const a = q(x), c = q(y); if (a !== px || c !== py) flat.push(a, c); px = a; py = c; }
  return flat;
};
const rivers = [];
for (const f of readJSON(await get('rivers')).features) {
  if (f.properties.featurecla !== 'River') continue;
  const parts = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
  for (const c of parts) { const l = line(c); if (l.length >= 4) rivers.push([f.properties.scalerank, l]); }
}
const lakes = [];
for (const f of readJSON(await get('lakes')).features) {
  const g = fixWinding(f.geometry);
  for (const poly of g.coordinates) { const l = line(poly[0]); if (l.length >= 8) lakes.push(l); }
}
/* which rivers and lakes run through a country: any of (a sample of) their points inside it */
const lineBox = (l) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); } return [[x0 / 100, y0 / 100], [x1 / 100, y1 / 100]]; };
const riverBoxes = rivers.map(([, l]) => lineBox(l)), lakeBoxes = lakes.map(lineBox);
function waterIn(f, b) {
  const touches = (l, box) => {
    if (!boundsOverlap(box, b)) return false;
    const n = l.length / 2, every = Math.max(1, Math.floor(n / 60));
    for (let i = 0; i < n; i += every) { const p = [l[i * 2] / 100, l[i * 2 + 1] / 100]; if (inBounds(b, p) && d3.geoContains(f, p)) return true; }
    return false;
  };
  return { r: rivers.map(([, l], i) => (touches(l, riverBoxes[i]) ? i : -1)).filter((i) => i >= 0), l: lakes.map((l, i) => (touches(l, lakeBoxes[i]) ? i : -1)).filter((i) => i >= 0) };
}

let total = 0;
for (const f of countries) {
  const area = d3.geoArea(f) * (180 / Math.PI) ** 2;
  const step = Math.max(0.02, Math.sqrt(area / TARGET));
  const b = d3.geoBounds(f);
  const pts = [];
  const counts = new Map();
  const near = regions.filter((r) => boundsOverlap(r.bounds, b));
  /* each piece of land on its own, so islands either side of the 180th meridian (Fiji) don't span the world */
  const parts = (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]).map((c) => ({ type: 'Polygon', coordinates: c }));
  for (const part of parts) {
  const pb = d3.geoBounds(part);
  const west = pb[0][0], east = pb[1][0] < pb[0][0] ? pb[1][0] + 360 : pb[1][0];
  for (let lat = pb[0][1] + step / 2, j = 0; lat < pb[1][1]; lat += step, j++) {
    const dLon = step / Math.max(0.15, Math.cos((lat * Math.PI) / 180));
    for (let lon0 = west + ((j % 2) * dLon) / 2, i = 0; lon0 < east; lon0 += dLon, i++) {
      /* nudge every point a little so the cover doesn't look like a grid */
      let lon = lon0 + (hash(i * 7 + 1, j * 13 + 5) - 0.5) * dLon * 0.7;
      const la = lat + (hash(i * 11 + 3, j * 5 + 9) - 0.5) * step * 0.7;
      if (lon > 180) lon -= 360;
      const p = [lon, la];
      if (!d3.geoContains(part, p)) continue;
      const z = climate(lon, la);
      let t = fromClimate(z, la);
      let region = null;
      /* where regions overlap, the smaller one is the more specific (the Central Highlands inside the Annamite Range) */
      for (const r of near) if ((!region || r.area < region.area) && inBounds(r.bounds, p) && d3.geoContains(r.geometry, p)) region = r;
      if (region) {
        const k = region.kind;
        if (k === 'mountains') t = coldZone(z) || t === 'N' ? 'N' : 'M';
        else if (k === 'desert') t = t === 'K' || coldZone(z) ? 'K' : 'D';
        else if (k === 'tundra') t = 'U';
        else if (k === 'delta' || k === 'wetland') t = 'W';
        else if ((k === 'plain' || k === 'valley' || k === 'basin') && 'TXOSV'.includes(t) && noise(lon / (step * 4), la / (step * 4)) > 0.35) t = 'G';
        else if (k === 'hills' && t !== 'N') t = 'M';
        if (t !== 'N' || k === 'mountains') counts.set(region, (counts.get(region) || 0) + 1);
        region.pts ||= new Map();
        if (!region.pts.has(f)) region.pts.set(f, []);
        region.pts.get(f).push(p);
      }
      /* farmland patches through temperate land */
      if ('TXO'.includes(t) && noise(lon / (step * 5) + 31, la / (step * 5) + 17) > 0.6) t = 'G';
      pts.push([q(lon), q(la), TYPES.indexOf(t)]);
    }
  }
  }
  if (!pts.length) {
    const c = d3.geoCentroid(f);
    pts.push([q(c[0]), q(c[1]), TYPES.indexOf(fromClimate(climate(c[0], c[1]), c[1]))]);
  }
  pts.sort((a, c) => c[1] - a[1]);
  /* labels: the regions covering the most points, at the point nearest their middle */
  const seen = new Set();
  const labels = [...counts.entries()].filter(([r]) => !seen.has(r.name) && seen.add(r.name)).filter(([, n]) => n >= Math.max(3, pts.length * 0.02)).sort((a, c) => c[1] - a[1]).slice(0, 6)
    .map(([r]) => {
      const ps = r.pts.get(f);
      const m = [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
      const best = ps.reduce((a, p) => (Math.hypot(p[0] - m[0], p[1] - m[1]) < Math.hypot(a[0] - m[0], a[1] - m[1]) ? p : a));
      return [q(best[0]) / 100, q(best[1]) / 100, r.name, r.kind];
    });
  const top = peaks.filter((p) => inBounds(b, p.ll) && d3.geoContains(f, p.ll)).sort((a, c) => c.elev - a.elev)[0];
  const out = { step: Math.round(step * 1000) / 1000, p: pts.flat(), labels, water: waterIn(f, b) };
  if (top) out.peak = [q(top.ll[0]) / 100, q(top.ll[1]) / 100, top.name, top.elev];
  fs.writeFileSync(path.join(outDir, `${natureKey(f)}.json`), JSON.stringify(out));
  for (const r of near) r.pts?.delete(f);
  total += pts.length;
}
console.log(`${countries.length} countries, ${total} points`);

fs.writeFileSync(path.join(outDir, 'water.json'), JSON.stringify({ rivers, lakes }));
console.log(`${rivers.length} river lines, ${lakes.length} lakes`);
