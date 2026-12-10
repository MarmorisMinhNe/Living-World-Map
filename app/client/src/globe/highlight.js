/*
 * How the picked country looks on the globe: its flag, or its nature (mountains, forests, deserts, fields,
 * rivers and lakes). The globe calls drawFlag / drawNature with the country's outline already set as the
 * clip, so everything here may spill over the border freely.
 *
 * Nature data comes from scripts/build-nature.mjs: one small file per country (points with a land type,
 * region labels, the highest peak) and one file of rivers and lakes for the whole world.
 */
import { flagSrc } from '../lib/util.js';

export const HL_MODES = ['colour', 'flag', 'nature'];
const TYPES = 'NMRVSDKTXCOGWUI';

/* ---------- loading ---------- */
export const natureKey = (f) => `${f.id || 'x'}_${f.properties.name}`.replace(/[^A-Za-z0-9]+/g, '_');
const natureCache = new Map();
export function loadNature(f) {
  const key = natureKey(f);
  if (!natureCache.has(key)) {
    natureCache.set(key, fetch(`/nature/${key}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => d && prepNature(d)).catch(() => null));
  }
  return natureCache.get(key);
}
function prepNature(d) {
  const n = d.p.length / 3;
  const lon = new Float32Array(n), lat = new Float32Array(n), type = new Uint8Array(n), rnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lon[i] = d.p[i * 3] / 100; lat[i] = d.p[i * 3 + 1] / 100; type[i] = d.p[i * 3 + 2];
    let h = Math.imul(d.p[i * 3] ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(d.p[i * 3 + 1], 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x27d4eb2d);
    rnd[i] = ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }
  const counts = new Array(TYPES.length).fill(0);
  for (const t of type) counts[t]++;
  const main = counts.indexOf(Math.max(...counts));
  return { step: d.step, n, lon, lat, type, rnd, main, labels: d.labels || [], peak: d.peak || null, water: d.water || null };
}

let waterP = null;
export function loadWater() {
  if (!waterP) {
    waterP = fetch('/nature/water.json').then((r) => (r.ok ? r.json() : { rivers: [], lakes: [] })).then((w) => {
      const box = (l) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); } return [x0 / 100, y0 / 100, x1 / 100, y1 / 100]; };
      const toLL = (l) => { const out = []; for (let i = 0; i < l.length; i += 2) out.push([l[i] / 100, l[i + 1] / 100]); return out; };
      return {
        rivers: w.rivers.map(([rank, l]) => ({ rank, box: box(l), shape: { type: 'LineString', coordinates: toLL(l) } })),
        lakes: w.lakes.map((l) => ({ box: box(l), shape: { type: 'Polygon', coordinates: [toLL(l)] } })),
      };
    }).catch(() => ({ rivers: [], lakes: [] }));
  }
  return waterP;
}
/** The rivers and lakes that run through a country (listed in its nature file), else those near it. */
export function waterFor(water, f, nat) {
  if (nat?.water) return { rivers: nat.water.r.map((i) => water.rivers[i]).filter(Boolean).sort((a, b) => b.rank - a.rank), lakes: nat.water.l.map((i) => water.lakes[i]).filter(Boolean) };
  const [[w, s], [e, n]] = f.bounds;
  const lonIn = (b) => (w <= e ? b[0] <= e && b[2] >= w : b[2] >= w || b[0] <= e);
  const hit = (b) => b[1] <= n && b[3] >= s && lonIn(b);
  return { rivers: water.rivers.filter((r) => hit(r.box)).sort((a, b) => b.rank - a.rank), lakes: water.lakes.filter((l) => hit(l.box)) };
}

const flagCache = new Map();
/** The flag drawn once onto a canvas (drawing an SVG every frame is slow). */
export function loadFlag(iso2) {
  const src = flagSrc(iso2);
  if (!src) return Promise.resolve(null);
  if (!flagCache.has(src)) {
    flagCache.set(src, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const w = 960, h = Math.round((w * (img.naturalHeight || 3)) / (img.naturalWidth || 4)) || 720;
        const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c);
      };
      img.onerror = () => resolve(null);
      img.src = src;
    }));
  }
  return flagCache.get(src);
}

/* ---------- flag ---------- */
/**
 * Fills the (already clipped) country with its flag, scaled to cover the main piece of land without
 * stretching, plus a soft sheen so it reads as cloth rather than paint.
 */
export function drawFlag(ctx, flag, box, alpha) {
  const [[x0, y0], [x1, y1]] = box;
  if (![x0, y0, x1, y1].every(Number.isFinite)) return;
  const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
  const k = Math.max(bw / flag.width, bh / flag.height) * 1.04;
  const w = flag.width * k, h = flag.height * k;
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(flag, x0 + (bw - w) / 2, y0 + (bh - h) / 2, w, h);
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.20)');
  ctx.fillStyle = g;
  ctx.fillRect(x0 - 2, y0 - 2, bw + 4, bh + 4);
  ctx.globalAlpha = 1;
}

/* ---------- nature ---------- */
const BASE = {
  N: '#a9a99a', M: '#8f9a63', R: '#2f7d3b', V: '#b9b55e', S: '#c8c07a', D: '#e5c27a', K: '#c3b08a', T: '#5e9f4a',
  X: '#6d9a56', C: '#3f7352', O: '#9fb06b', G: '#b9c86c', W: '#82bb8c', U: '#a9b393', I: '#eef4f8',
};
const SPR = 64; // sprite size; the point sits at (32, 56)
let sprites = null;
function sprite(draw) {
  const c = Object.assign(document.createElement('canvas'), { width: SPR, height: SPR });
  const g = c.getContext('2d');
  g.lineJoin = 'round'; g.lineCap = 'round';
  draw(g);
  return c;
}
function blob(color) {
  return sprite((g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, color); r.addColorStop(0.55, color); r.addColorStop(1, color + '00');
    g.fillStyle = r; g.fillRect(0, 0, SPR, SPR);
  });
}
function mountain(g, snow, rock, shade) {
  const peak = (x, base, w, h, s) => {
    g.beginPath(); g.moveTo(x - w, base); g.lineTo(x, base - h); g.lineTo(x + w, base); g.closePath();
    g.fillStyle = rock; g.fill();
    g.beginPath(); g.moveTo(x, base - h); g.lineTo(x + w, base); g.lineTo(x + w * 0.15, base); g.closePath();
    g.fillStyle = shade; g.fill();
    if (s) {
      g.beginPath(); g.moveTo(x, base - h);
      g.lineTo(x - w * 0.36, base - h * 0.62); g.lineTo(x - w * 0.14, base - h * 0.68); g.lineTo(x, base - h * 0.58);
      g.lineTo(x + w * 0.16, base - h * 0.7); g.lineTo(x + w * 0.36, base - h * 0.62); g.closePath();
      g.fillStyle = '#ffffff'; g.fill();
    }
    g.beginPath(); g.moveTo(x - w, base); g.lineTo(x, base - h); g.lineTo(x + w, base);
    g.strokeStyle = 'rgba(40,30,20,0.45)'; g.lineWidth = 1.6; g.stroke();
  };
  peak(20, 56, 15, 26, snow);
  peak(36, 57, 22, 44, snow);
}
function tree(g, x, base, r, c1, c2) {
  g.fillStyle = '#6b4a2b'; g.fillRect(x - 1.6, base - r * 0.9, 3.2, r * 0.9);
  g.beginPath(); g.arc(x, base - r * 1.6, r, 0, Math.PI * 2); g.fillStyle = c1; g.fill();
  g.beginPath(); g.arc(x - r * 0.3, base - r * 1.85, r * 0.5, 0, Math.PI * 2); g.fillStyle = c2; g.fill();
  g.beginPath(); g.arc(x, base - r * 1.6, r, 0, Math.PI * 2); g.strokeStyle = 'rgba(20,40,20,0.35)'; g.lineWidth = 1.2; g.stroke();
}
function pine(g, x, base, h, c1, c2) {
  g.fillStyle = '#5a3d22'; g.fillRect(x - 1.5, base - 5, 3, 5);
  for (let i = 0; i < 3; i++) {
    const y = base - 4 - i * h * 0.26, w = h * (0.34 - i * 0.08);
    g.beginPath(); g.moveTo(x - w, y); g.lineTo(x, y - h * 0.42); g.lineTo(x + w, y); g.closePath();
    g.fillStyle = i === 2 ? c2 : c1; g.fill();
    g.strokeStyle = 'rgba(10,30,20,0.35)'; g.lineWidth = 1; g.stroke();
  }
}
function tuft(g, x, base, h, color) {
  g.strokeStyle = color; g.lineWidth = 2;
  for (const a of [-0.5, -0.2, 0.1, 0.4]) { g.beginPath(); g.moveTo(x + a * 6, base); g.quadraticCurveTo(x + a * 8, base - h * 0.6, x + a * 16, base - h); g.stroke(); }
}
function field(g, c1, c2) {
  g.save(); g.translate(32, 50); g.transform(1, 0, -0.45, 0.55, 0, 0);
  for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? c1 : c2; g.fillRect(-22, -36 + i * 7, 44, 7); }
  g.strokeStyle = 'rgba(70,80,30,0.35)'; g.lineWidth = 1.5; g.strokeRect(-22, -36, 44, 42);
  g.restore();
}
function makeSprites() {
  const s = {};
  s.N = [sprite((g) => mountain(g, true, '#9a9288', '#6f685f'))];
  s.M = [sprite((g) => mountain(g, false, '#a0825c', '#755d40'))];
  s.R = [sprite((g) => { tree(g, 22, 56, 10, '#1f6b30', '#2e8a40'); tree(g, 40, 57, 12, '#267a36', '#36994a'); tree(g, 31, 59, 9, '#1c6a2e', '#2f8a40'); })];
  s.T = [sprite((g) => tree(g, 32, 57, 12, '#3f8f3e', '#5fb052')), sprite((g) => { tree(g, 24, 56, 9, '#468f3a', '#62ad4e'); tree(g, 40, 58, 10, '#3d8737', '#5aa84c'); })];
  s.X = [sprite((g) => { tree(g, 24, 57, 10, '#4f8f3e', '#6aad52'); pine(g, 42, 58, 30, '#2f6b45', '#3d8152'); })];
  s.C = [sprite((g) => pine(g, 32, 58, 40, '#235c3c', '#2f744b')), sprite((g) => { pine(g, 24, 57, 32, '#245e3d', '#30764c'); pine(g, 41, 59, 36, '#1f5536', '#2b6c44'); })];
  s.V = [sprite((g) => tuft(g, 32, 56, 16, '#a59a3a')), sprite((g) => {
    g.fillStyle = '#6a4b2c'; g.fillRect(31, 34, 3, 22);
    g.beginPath(); g.ellipse(32, 33, 18, 6, 0, 0, Math.PI * 2); g.fillStyle = '#6f8b2e'; g.fill();
    g.strokeStyle = 'rgba(40,50,10,0.4)'; g.lineWidth = 1.2; g.stroke();
  })];
  s.S = [sprite((g) => tuft(g, 32, 56, 13, '#a39c4f'))];
  s.D = [sprite((g) => {
    /* two crescent dunes, lit from the left */
    const dune = (x, y, w, h) => {
      g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x - w * 0.2, y - h * 1.5, x + w, y); g.closePath(); g.fillStyle = '#f0cd8a'; g.fill();
      g.beginPath(); g.moveTo(x - w * 0.05, y - h * 0.72); g.quadraticCurveTo(x + w * 0.5, y - h * 0.5, x + w, y); g.lineTo(x + w * 0.1, y); g.closePath(); g.fillStyle = '#c99250'; g.fill();
    };
    dune(22, 50, 16, 14); dune(38, 58, 22, 18);
  })];
  s.K = [sprite((g) => { for (const [x, y, r] of [[22, 54, 6], [36, 55, 8], [46, 56, 4]]) { g.beginPath(); g.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2); g.fillStyle = '#9a8a6e'; g.fill(); g.strokeStyle = 'rgba(60,45,30,0.4)'; g.lineWidth = 1; g.stroke(); } })];
  s.O = [sprite((g) => { for (const [x, y, r] of [[24, 52, 7], [38, 53, 8]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#7d9757'; g.fill(); g.strokeStyle = 'rgba(40,50,20,0.35)'; g.lineWidth = 1.1; g.stroke(); } })];
  s.G = [sprite((g) => field(g, '#d8c566', '#a8c45a')), sprite((g) => field(g, '#c9d06e', '#94b850'))];
  s.W = [sprite((g) => tuft(g, 32, 56, 12, '#4f8f5a'))]; // reeds
  s.U = [sprite((g) => tuft(g, 32, 56, 8, '#7f8a62'))];
  s.I = [];
  s.blob = Object.fromEntries(Object.entries(BASE).map(([k, c]) => [k, blob(c)]));
  return s;
}
/* how often each land type gets a little picture, so busy ones don't crowd the map */
const DENSITY = { N: 0.6, M: 0.5, R: 0.9, T: 0.75, X: 0.75, C: 0.85, V: 0.5, S: 0.45, D: 0.6, K: 0.45, O: 0.6, G: 0.55, W: 0.7, U: 0.35, I: 0 };

/**
 * Paints the country's land (already clipped to its outline).
 * proj: [lon, lat] -> [x, y]; facing(lon, lat): true if on the near side; r: globe radius in px.
 */
export function drawNature(ctx, nat, water, { proj, facing, r, path, alpha }) {
  if (!sprites) sprites = makeSprites();
  const stepPx = (nat.step * Math.PI / 180) * r;
  ctx.globalAlpha = alpha;
  /* 1. ground colour: the main land type, then a soft blob of colour per point */
  ctx.fillStyle = BASE[TYPES[nat.main]];
  ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
  const xs = new Float32Array(nat.n), ys = new Float32Array(nat.n), on = new Uint8Array(nat.n);
  const b = Math.max(3, stepPx * 2.6);
  for (let i = 0; i < nat.n; i++) {
    if (!facing(nat.lon[i], nat.lat[i])) continue;
    const p = proj([nat.lon[i], nat.lat[i]]);
    if (!p) continue;
    xs[i] = p[0]; ys[i] = p[1]; on[i] = 1;
    ctx.drawImage(sprites.blob[TYPES[nat.type[i]]], p[0] - b / 2, p[1] - b / 2, b, b);
  }
  /* 2. lakes and rivers */
  if (water) {
    ctx.beginPath();
    for (const l of water.lakes) path(l.shape);
    ctx.fillStyle = '#4f9fd0'; ctx.fill();
    ctx.strokeStyle = 'rgba(220,240,255,0.55)'; ctx.lineWidth = 1; ctx.stroke();
    const zoomW = Math.min(1.6, Math.max(0.6, r / 900));
    /* a green band of farmland and trees along big rivers (the Nile through the desert), then the rivers;
       one stroke per river size keeps this cheap on countries with many rivers */
    const byRank = water.byRank || (water.byRank = groupByRank(water.rivers));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(86,150,62,0.55)';
    for (const [rank, list] of byRank) {
      if (rank > 5) continue;
      ctx.beginPath(); for (const rv of list) path(rv.shape);
      ctx.lineWidth = Math.max(3, (9 - rank) * zoomW); ctx.stroke();
    }
    ctx.strokeStyle = '#4a9bd1';
    for (const [rank, list] of byRank) {
      ctx.beginPath(); for (const rv of list) path(rv.shape);
      ctx.lineWidth = Math.max(0.8, (3.2 - rank * 0.32) * zoomW); ctx.stroke();
    }
  }
  /* 3. little pictures, north to south so the nearer ones overlap the farther ones */
  if (stepPx >= 3.5) {
    /* at country scale the points are close together: draw fewer, bigger pictures rather than a speckle */
    const gs = Math.min(40, Math.max(18, stepPx * 1.35));
    const keep = Math.min(1, ((stepPx * 1.5) / gs) ** 2);
    for (let i = 0; i < nat.n; i++) {
      if (!on[i]) continue;
      const t = TYPES[nat.type[i]];
      if (nat.rnd[i] > DENSITY[t] * keep) continue;
      const list = sprites[t];
      if (!list.length) continue;
      const spr = list[Math.floor(nat.rnd[i] * 97) % list.length];
      const s = gs * (0.82 + ((nat.rnd[i] * 13) % 1) * 0.36) * (t === 'N' || t === 'M' ? 1.3 : 1);
      ctx.drawImage(spr, xs[i] - s / 2, ys[i] - s * (56 / SPR), s, s);
    }
  }
  ctx.globalAlpha = 1;
}

function groupByRank(rivers) {
  const m = new Map();
  for (const rv of rivers) { if (!m.has(rv.rank)) m.set(rv.rank, []); m.get(rv.rank).push(rv); }
  return [...m.entries()].sort((a, b) => b[0] - a[0]);
}

/** Names of mountain ranges, deserts and deltas, and the highest peak. Drawn after the clip is lifted. */
export function drawNatureLabels(ctx, nat, { proj, facing, r, alpha }) {
  /* only once the country is big enough on screen for the names not to pile up (phones, small zoom) */
  if ((nat.step * Math.PI / 180) * r < 5) return;
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const [lon, lat, name, kind] of nat.labels) {
    if (!facing(lon, lat)) continue;
    const p = proj([lon, lat]);
    if (!p) continue;
    ctx.font = `italic 600 ${kind === 'mountains' ? 12.5 : 12}px Inter, sans-serif`;
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(20,30,25,0.75)'; ctx.strokeText(name, p[0], p[1]);
    ctx.fillStyle = kind === 'mountains' ? '#f5efe2' : kind === 'desert' ? '#fff0cf' : '#eaf7e6';
    ctx.fillText(name, p[0], p[1]);
  }
  if (nat.peak && facing(nat.peak[0], nat.peak[1])) {
    const p = proj([nat.peak[0], nat.peak[1]]);
    if (p) {
      const text = `▲ ${nat.peak[2]} · ${nat.peak[3].toLocaleString('en-US')} m`;
      ctx.font = '700 12px Inter, sans-serif'; ctx.textAlign = 'left';
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(20,30,25,0.8)'; ctx.strokeText(text, p[0] - 4, p[1]);
      ctx.fillStyle = '#ffffff'; ctx.fillText(text, p[0] - 4, p[1]);
    }
  }
  ctx.globalAlpha = 1;
}
