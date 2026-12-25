import * as d3 from 'd3';
import { subsolarPoint } from './globe.js';
import { clamp, angDist } from '../lib/util.js';

/*
 * Decorations that follow the real sun:
 *  - behind the globe: a starfield that twinkles, with a rare shooting star
 *  - on the globe: city lights at capitals on the night side, the sun's glint on the ocean,
 *    aurora curtains near the poles at night, and planes flying great-circle routes between big capitals
 * Polar ice is drawn by the globe itself. With reduced motion everything is still.
 */
const RAD = Math.PI / 180;
const AURORA_POLES = [[-72.6, 80.7], [107.3, -80.6]]; // geomagnetic poles, roughly
/* Aurora ribbons: several bands of colour side by side around each magnetic pole. Each band bends and drifts over time,
   its curtains stretch up and down, and it only shows in stretches, so it reads as flowing light, not a ring. */
const AURORA_BANDS = [
  { r: 17.5, base: [80, 255, 160], top: [60, 210, 255], h: 0.090, ph: 0.0, sp: 0.50 },
  { r: 20.0, base: [120, 255, 120], top: [90, 255, 200], h: 0.110, ph: 1.7, sp: -0.38 },
  { r: 22.5, base: [255, 90, 190], top: [150, 90, 255], h: 0.080, ph: 3.1, sp: 0.30 },
  { r: 25.0, base: [70, 200, 255], top: [170, 110, 255], h: 0.070, ph: 4.4, sp: -0.45 },
];
const AURORA_STEPS = 110;
/** A point at angular distance r (degrees) from the pole p, at bearing b (radians). */
function fromPole(p, r, b) {
  const φ1 = p[1] * RAD, λ1 = p[0] * RAD, δ = r * RAD;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(b));
  const λ2 = λ1 + Math.atan2(Math.sin(b) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [((λ2 / RAD + 540) % 360) - 180, φ2 / RAD];
}
const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
/* A few container ships on real shipping lanes, as waypoints [lon, lat] that keep to open water. */
const SEA_LANES = [
  [[121.9, 30.9], [123.2, 25.5], [118.5, 19], [111, 11], [105.6, 3.2], [103.9, 1.25]],                      // Shanghai to Singapore
  [[103.9, 1.25], [98.6, 5.4], [88, 6], [77, 5.6], [60, 12.6], [51.5, 12.4], [43.4, 12.6], [38.5, 20.5], [34.2, 27.4], [32.55, 29.9]], // Singapore to Suez
  [[-5.6, 35.95], [2, 37.4], [11.5, 37.6], [20, 34.8], [28, 33.4], [32.3, 31.3]],                            // Gibraltar to Port Said
  [[4.1, 52.0], [1.6, 51.0], [-4.8, 49.6], [-25, 46.5], [-50, 42.5], [-66, 40.4], [-73.9, 40.45]],           // Rotterdam to New York
  [[139.8, 35.2], [150, 38.5], [170, 44], [-170, 46], [-150, 43], [-132, 37.5], [-118.3, 33.6]],             // Tokyo to Los Angeles
  [[18.3, -34.1], [5, -31], [-15, -27.5], [-32, -24.5], [-43.1, -23.1]],                                       // Cape Town to Rio de Janeiro
];
const ROUTES = [['GBR', 'USA'], ['FRA', 'BRA'], ['ARE', 'GBR'], ['SGP', 'AUS'], ['JPN', 'USA'], ['IND', 'ZAF'], ['CHN', 'DEU'], ['VNM', 'KOR'], ['EGY', 'TUR'], ['MEX', 'ARG'], ['RUS', 'IND'], ['NGA', 'KEN']];

export function startDecor(spaceCanvas, fxCanvas, globe, { reduce, countries }) {
  const sctx = spaceCanvas.getContext('2d');
  const fctx = fxCanvas.getContext('2d');
  let on = true;
  let dpr = 1, W = 0, H = 0;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let stars = [];
  let shooting = null, nextShot = performance.now() + 6000;
  let sun = subsolarPoint();
  setInterval(() => { sun = subsolarPoint(); }, 60e3);

  /* The still part of the sky (faint nebula clouds and a few thousand dim stars) is painted once into an
     offscreen image; each frame only copies it and twinkles the brighter stars on top. */
  const sky = document.createElement('canvas');
  /* Two nebula layers, painted at half resolution (they are only soft glows) with a margin around the screen,
     drift slowly in different directions and breathe a little, so the purple clouds seem to flow. */
  const nebA = document.createElement('canvas'), nebB = document.createElement('canvas');
  const NEB_PAD = 0.12;
  let sparkles = [];
  function paintNebula(cv, seedN, count) {
    const k = 0.5, w = W * (1 + 2 * NEB_PAD), h = H * (1 + 2 * NEB_PAD);
    cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
    const g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, W * NEB_PAD * k, H * NEB_PAD * k);
    seed = seedN;
    g.globalCompositeOperation = 'lighter';
    const cols = [[122, 60, 255], [150, 70, 255], [190, 80, 255], [255, 79, 170], [100, 70, 230], [63, 170, 255]];
    const D = Math.hypot(W, H);
    for (let i = 0; i < count; i++) {
      const t = rnd();
      const x = W * (-0.05 + t * 1.1) + (rnd() - 0.5) * W * 0.3;
      const y = H * (0.85 - t * 0.75) + (rnd() - 0.5) * H * 0.4;
      const r = D * (0.07 + rnd() ** 2 * 0.22);
      const [cr, cg, cb] = cols[(rnd() * cols.length) | 0];
      const a = 0.03 + rnd() * 0.045;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
      rg.addColorStop(0.5, `rgba(${cr},${cg},${cb},${a * 0.45})`);
      rg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  function paintSky() {
    paintNebula(nebA, 29, 30);
    paintNebula(nebB, 71, 24);
    sky.width = W * dpr; sky.height = H * dpr;
    const g = sky.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed = 29;
    const D = Math.hypot(W, H);
    /* darker dust lanes cutting through the glow */
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 14; i++) {
      const t = rnd();
      const x = W * t, y = H * (0.8 - t * 0.65) + (rnd() - 0.5) * H * 0.15, r = D * (0.03 + rnd() * 0.06);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(3,10,20,0.22)'); rg.addColorStop(1, 'rgba(3,10,20,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    /* dim background stars, more of them inside the nebula band */
    const n = Math.round((W * H) / 900);
    for (let i = 0; i < n; i++) {
      let x = rnd() * W, y = rnd() * H;
      if (rnd() < 0.45) { const t = rnd(); x = W * t + (rnd() - 0.5) * W * 0.2; y = H * (0.85 - t * 0.75) + (rnd() - 0.5) * H * 0.28; }
      const tint = rnd();
      g.fillStyle = tint < 0.12 ? '#ffe2c4' : tint < 0.24 ? '#c9d8ff' : '#eef6ff';
      g.globalAlpha = 0.12 + rnd() ** 2 * 0.4;
      g.beginPath(); g.arc(x, y, 0.3 + rnd() ** 4 * 0.9, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    for (const c of [spaceCanvas, fxCanvas]) { c.width = W * dpr; c.height = H * dpr; }
    paintSky();
    spaceAt = -Infinity; // resizing cleared the canvas
    seed = 11;
    stars = Array.from({ length: Math.round((W * H) / 5200) }, () => ({ x: rnd() * W, y: rnd() * H, r: 0.35 + rnd() ** 3 * 1.3, a: 0.25 + rnd() * 0.55, s: 0.4 + rnd() * 1.6, p: rnd() * 6.3, warm: rnd() < 0.15 }));
    /* a handful of bright stars with soft cross-shaped flares that shimmer slowly */
    sparkles = Array.from({ length: Math.max(5, Math.round((W * H) / 160000)) }, () => ({ x: rnd() * W, y: rnd() * H, s: 2.5 + rnd() * 3.5, p: rnd() * 6.3, sp: 0.25 + rnd() * 0.35, c: rnd() < 0.3 ? [255, 214, 170] : rnd() < 0.5 ? [190, 215, 255] : [235, 245, 255] }));
  }

  /* city lights: capitals, brighter for bigger countries */
  let lights = [];
  function buildLights() {
    lights = countries().filter((c) => c.capitalLL).map((c) => ({
      ll: [c.capitalLL[1], c.capitalLL[0]],
      size: clamp(Math.log10(Math.max(1e5, c.stats?.pop?.[0] ?? c.population ?? 1e5)) - 4.6, 0.4, 4.5),
      p: Math.random() * 6.3,
    }));
  }
  /* flight routes between capitals */
  let flights = [];
  function buildFlights() {
    const by = new Map(countries().map((c) => [c.iso3, c]));
    flights = ROUTES.map(([a, b], i) => {
      const A = by.get(a)?.capitalLL, B = by.get(b)?.capitalLL;
      if (!A || !B) return null;
      const from = [A[1], A[0]], to = [B[1], B[0]];
      const interp = d3.geoInterpolate(from, to);
      const dist = angDist(from, to);
      return { interp, dist, period: 18000 + dist * 9000, offset: i * 2300 };
    }).filter(Boolean);
  }

  /* ships: each sails its lane over a few minutes, then turns round and sails back */
  const ships = SEA_LANES.map((pts, i) => {
    const segs = [];
    let total = 0;
    for (let j = 1; j < pts.length; j++) { const d = angDist(pts[j - 1], pts[j]); segs.push({ at: total, d, f: d3.geoInterpolate(pts[j - 1], pts[j]) }); total += d; }
    return { segs, total, period: 140000 + total * 60000, offset: i * 37000 };
  });
  const shipAt = (S, k) => {
    const want = k * S.total;
    let seg = S.segs[S.segs.length - 1];
    for (const g of S.segs) if (want <= g.at + g.d) { seg = g; break; }
    return seg.f(clamp((want - seg.at) / (seg.d || 1), 0, 1));
  };

  /* cos of the sun's angle from the zenith at a point: > 0 day, < 0 night */
  const sunUp = (ll) => Math.cos(angDist(ll, sun));
  /* how dark it is, 0 (day) to 1 (night), with a twilight ramp */
  const darkness = (ll) => clamp((-sunUp(ll) + 0.02) / 0.18, 0, 1);

  function drawSpace(t) {
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.clearRect(0, 0, W, H);
    if (!on) return;
    /* the nebula drifts a few dozen pixels over about a minute, and breathes */
    const T = reduce ? 0 : t / 1000;
    const nw = W * (1 + 2 * NEB_PAD), nh = H * (1 + 2 * NEB_PAD);
    sctx.globalAlpha = 0.85 + 0.15 * Math.sin(T * 0.11);
    sctx.drawImage(nebA, -W * NEB_PAD + Math.sin(T * 0.045) * W * 0.035, -H * NEB_PAD + Math.cos(T * 0.037) * H * 0.03, nw, nh);
    sctx.globalAlpha = 0.75 + 0.25 * Math.sin(T * 0.08 + 2);
    sctx.drawImage(nebB, -W * NEB_PAD - Math.sin(T * 0.033 + 1) * W * 0.04, -H * NEB_PAD + Math.sin(T * 0.041) * H * 0.035, nw, nh);
    sctx.globalAlpha = 1;
    sctx.drawImage(sky, 0, 0, W, H);
    for (const sp of sparkles) {
      const k = reduce ? 0.7 : 0.55 + 0.45 * Math.sin(t / 1000 * sp.sp * 2 + sp.p) ** 2;
      const [r, g, b] = sp.c, L = sp.s * (3 + 2.5 * k);
      sctx.globalAlpha = 0.85 * k;
      const halo = sctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, sp.s * 2.2);
      halo.addColorStop(0, `rgba(${r},${g},${b},0.9)`); halo.addColorStop(0.25, `rgba(${r},${g},${b},0.35)`); halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = halo; sctx.beginPath(); sctx.arc(sp.x, sp.y, sp.s * 2.2, 0, Math.PI * 2); sctx.fill();
      sctx.globalAlpha = 0.5 * k;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const lg = sctx.createLinearGradient(sp.x - dx * L, sp.y - dy * L, sp.x + dx * L, sp.y + dy * L);
        lg.addColorStop(0, `rgba(${r},${g},${b},0)`); lg.addColorStop(0.5, `rgba(${r},${g},${b},0.9)`); lg.addColorStop(1, `rgba(${r},${g},${b},0)`);
        sctx.strokeStyle = lg; sctx.lineWidth = 1;
        sctx.beginPath(); sctx.moveTo(sp.x - dx * L, sp.y - dy * L); sctx.lineTo(sp.x + dx * L, sp.y + dy * L); sctx.stroke();
      }
    }
    for (const s of stars) {
      const tw = reduce ? 1 : 0.65 + 0.35 * Math.sin(t / 1000 * s.s + s.p);
      sctx.globalAlpha = s.a * tw;
      sctx.fillStyle = s.warm ? '#ffe9c4' : '#e6f3ff';
      sctx.beginPath(); sctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); sctx.fill();
    }
    if (!reduce) {
      if (!shooting && t > nextShot) {
        const x = Math.random() * W * 0.8 + W * 0.1, y = Math.random() * H * 0.4;
        const ang = (20 + Math.random() * 30) * RAD * (Math.random() < 0.5 ? 1 : -1) + Math.PI / 2 * 0;
        shooting = { x, y, dx: Math.cos(ang) * (Math.random() < 0.5 ? 1 : -1), dy: Math.abs(Math.sin(ang)), start: t, dur: 900 };
      }
      if (shooting) {
        const k = (t - shooting.start) / shooting.dur;
        if (k >= 1) { shooting = null; nextShot = t + 9000 + Math.random() * 14000; } else {
          const len = 140, x = shooting.x + shooting.dx * 420 * k, y = shooting.y + shooting.dy * 420 * k;
          const g = sctx.createLinearGradient(x, y, x - shooting.dx * len, y - shooting.dy * len);
          g.addColorStop(0, `rgba(255,255,255,${0.9 * Math.sin(Math.PI * k)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
          sctx.globalAlpha = 1; sctx.strokeStyle = g; sctx.lineWidth = 1.6;
          sctx.beginPath(); sctx.moveTo(x, y); sctx.lineTo(x - shooting.dx * len, y - shooting.dy * len); sctx.stroke();
        }
      }
    }
    sctx.globalAlpha = 1;
  }

  function drawFx(t) {
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fctx.clearRect(0, 0, W, H);
    /* a soft ring pulses out of the capital badge, so people notice they can click it */
    const pp = globe.pinPoint?.();
    if (pp && !reduce) {
      for (const k of [(t % 2200) / 2200, ((t + 1100) % 2200) / 2200]) {
        fctx.globalAlpha = 0.55 * (1 - k);
        fctx.strokeStyle = '#ffb38f'; fctx.lineWidth = 2;
        fctx.beginPath(); fctx.arc(pp[0], pp[1], 10 + k * 18, 0, Math.PI * 2); fctx.stroke();
      }
      fctx.globalAlpha = 1;
    }
    if (!on) return;
    const { rot, scale, projection } = globe.state();
    const R = projection.scale(), [cx, cy] = projection.translate();
    const centre = [-rot[0], -rot[1]];
    const facing = (ll, m = 0) => angDist(ll, centre) < Math.PI / 2 - m;
    const sel = globe.hasSelection();
    const T = reduce ? 0 : t / 1000;

    fctx.save();
    fctx.beginPath(); fctx.arc(cx, cy, R, 0, Math.PI * 2); fctx.clip();

    /* sun glint on the ocean */
    if (facing(sun, 0.05)) {
      const [x, y] = projection(sun);
      const tilt = Math.cos(angDist(sun, centre));
      const rg = R * 0.22 * (0.6 + 0.4 * tilt);
      const a = (0.34 + 0.08 * Math.sin(T * 1.3)) * tilt;
      const g = fctx.createRadialGradient(x, y, 0, x, y, rg);
      g.addColorStop(0, `rgba(255,250,225,${a})`); g.addColorStop(0.4, `rgba(255,240,200,${a * 0.45})`); g.addColorStop(1, 'rgba(255,240,200,0)');
      fctx.globalCompositeOperation = 'screen';
      fctx.fillStyle = g; fctx.beginPath(); fctx.arc(x, y, rg, 0, Math.PI * 2); fctx.fill();
      fctx.globalCompositeOperation = 'source-over';
    }

    /* city lights on the night side */
    const lightScale = clamp(0.8 + (scale - 1) * 0.25, 0.8, 2.2);
    for (const L of lights) {
      if (!facing(L.ll, 0.03)) continue;
      const dk = darkness(L.ll);
      if (dk <= 0.02) continue;
      const [x, y] = projection(L.ll);
      const edge = Math.cos(angDist(L.ll, centre));
      const r = (4.5 + L.size * 3.6) * lightScale * (0.5 + 0.5 * edge);
      const a = dk * (0.75 + 0.25 * Math.sin(T * 1.7 + L.p));
      const g = fctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,240,180,${a})`); g.addColorStop(0.3, `rgba(255,205,115,${0.6 * a})`); g.addColorStop(1, 'rgba(255,170,70,0)');
      fctx.fillStyle = g; fctx.beginPath(); fctx.arc(x, y, r, 0, Math.PI * 2); fctx.fill();
      /* a bright core, so the city reads as a point of light */
      fctx.fillStyle = `rgba(255,248,220,${Math.min(1, a * 1.1)})`; fctx.beginPath(); fctx.arc(x, y, Math.max(1.2, r * 0.16), 0, Math.PI * 2); fctx.fill();
    }

    /* aurora: flowing ribbons of colour near the magnetic poles, only in the dark, fading as you zoom in */
    const auroraA = clamp(1.5 - scale * 0.32, 0, 1) * (sel ? 0.5 : 1);
    if (auroraA > 0.02) {
      fctx.globalCompositeOperation = 'lighter';
      for (const pole of AURORA_POLES) {
        if (angDist(pole, centre) > Math.PI / 2 + 0.55) continue; // the whole oval is behind the globe
        for (const band of AURORA_BANDS) {
          let prev = null;
          for (let i = 0; i <= AURORA_STEPS; i++) {
            const b = (i / AURORA_STEPS) * Math.PI * 2;
            /* the band bends: its distance from the pole waves along its length and drifts with time */
            const rr = band.r + 2.4 * Math.sin(3 * b + T * band.sp + band.ph) + 1.3 * Math.sin(7 * b - T * 0.6 * band.sp + band.ph * 2) + 0.6 * Math.sin(15 * b + T * 1.1);
            const ll = fromPole(pole, rr, b);
            /* it only glows in stretches, which slide around the pole */
            const env = smooth((Math.sin(2 * b + T * band.sp * 0.7 + band.ph) + Math.sin(5 * b - T * 0.25 + band.ph) * 0.6 + 0.35) / 1.1);
            const ok = facing(ll, 0.08);
            const dk = ok ? darkness(ll) : 0;
            const pt = ok ? projection(ll) : null;
            const cur = pt && { x: pt[0], y: pt[1], k: dk * env * Math.cos(angDist(ll, centre)) ** 1.2,
              /* curtains stretch up and down like a breathing wave */
              h: R * band.h * (0.55 + 0.45 * Math.sin(b * 9 + T * 1.6 + band.ph) * Math.sin(b * 4 - T * 0.9)) };
            if (prev && cur && prev.k + cur.k > 0.02 && Math.hypot(cur.x - prev.x, cur.y - prev.y) < R * 0.2) {
              const up = (q) => { const dx = q.x - cx, dy = q.y - cy, l = Math.hypot(dx, dy) || 1; return [q.x + dx / l * q.h, q.y + dy / l * q.h]; };
              const [ax, ay] = up(prev), [bx, by] = up(cur);
              const mx = (prev.x + cur.x) / 2, my = (prev.y + cur.y) / 2;
              const a = 0.75 * auroraA * (prev.k + cur.k) / 2;
              const g = fctx.createLinearGradient(mx, my, (ax + bx) / 2, (ay + by) / 2);
              const [r1, g1, b1] = band.base, [r2, g2, b2] = band.top;
              g.addColorStop(0, `rgba(${r1},${g1},${b1},${a})`);
              g.addColorStop(0.35, `rgba(${r1},${g1},${b1},${a * 0.7})`);
              g.addColorStop(1, `rgba(${r2},${g2},${b2},0)`);
              fctx.fillStyle = g;
              fctx.beginPath(); fctx.moveTo(prev.x, prev.y); fctx.lineTo(cur.x, cur.y); fctx.lineTo(bx, by); fctx.lineTo(ax, ay); fctx.closePath(); fctx.fill();
            }
            prev = cur;
          }
        }
      }
      fctx.globalCompositeOperation = 'source-over';
    }
    /* ships: a small hull with a white wake, a warm deck light at night */
    const shipA = (sel ? 0.5 : 1) * clamp(1.6 - scale * 0.12, 0.35, 1);
    const shipScale = clamp(1.3 + (scale - 1) * 0.3, 1.3, 2.8);
    for (const S of ships) {
      /* by the clock, so ships are spread out and carry on where they were after a reload */
      const ph = reduce ? 0.3 : ((Date.now() + S.offset) % (S.period * 2)) / S.period;
      const k = ph <= 1 ? ph : 2 - ph; // there and back
      const ll = shipAt(S, k), ahead = shipAt(S, clamp(k + (ph <= 1 ? 0.004 : -0.004), 0, 1));
      if (!facing(ll, 0.05) || !facing(ahead, 0.05)) continue;
      const [x, y] = projection(ll), [ax, ay] = projection(ahead);
      const ang = Math.atan2(ay - y, ax - x);
      const edge = Math.cos(angDist(ll, centre));
      fctx.save(); fctx.translate(x, y); fctx.rotate(ang); fctx.scale(shipScale, shipScale * (0.45 + 0.55 * edge));
      /* wake: two faint lines opening out behind the stern */
      fctx.globalAlpha = 0.45 * shipA; fctx.strokeStyle = '#e8f6ff'; fctx.lineWidth = 0.8;
      fctx.beginPath(); fctx.moveTo(-5, -1); fctx.lineTo(-17, -4.5); fctx.moveTo(-5, 1); fctx.lineTo(-17, 4.5); fctx.stroke();
      /* hull and bridge */
      fctx.globalAlpha = 0.95 * shipA;
      fctx.fillStyle = '#d9583b';
      fctx.beginPath(); fctx.moveTo(7, 0); fctx.lineTo(3.5, -2.4); fctx.lineTo(-5.5, -2.4); fctx.lineTo(-5.5, 2.4); fctx.lineTo(3.5, 2.4); fctx.closePath(); fctx.fill();
      fctx.fillStyle = '#f4f8fb'; fctx.fillRect(-4.8, -1.5, 2.6, 3);
      fctx.fillStyle = '#3d6f8f'; fctx.fillRect(-1.6, -1.6, 4.2, 3.2);
      const dk = darkness(ll);
      if (dk > 0.2) { fctx.globalAlpha = dk * shipA; fctx.fillStyle = '#ffe9a8'; fctx.beginPath(); fctx.arc(-3.5, 0, 1.1, 0, Math.PI * 2); fctx.fill(); }
      fctx.restore();
    }
    fctx.globalAlpha = 1;
    fctx.restore();

    /* flights: thin arcs lifted off the surface, with a small plane gliding along */
    const flightA = (sel ? 0.35 : 1) * clamp(2.2 - scale * 0.4, 0.25, 1);
    for (const F of flights) {
      const lift = (k) => 1 + Math.sin(Math.PI * k) * Math.min(0.08, F.dist * 0.05);
      const pt = (k) => {
        const ll = F.interp(k);
        if (!facing(ll, 0.02)) return null;
        const [x, y] = projection(ll);
        const l = lift(k);
        return [cx + (x - cx) * l, cy + (y - cy) * l];
      };
      fctx.globalAlpha = 0.4 * flightA;
      fctx.strokeStyle = '#e8f6ff'; fctx.lineWidth = 1; fctx.setLineDash([3, 4]);
      fctx.beginPath();
      let pen = false;
      for (let i = 0; i <= 48; i++) {
        const p = pt(i / 48);
        if (!p) { pen = false; continue; }
        if (pen) fctx.lineTo(p[0], p[1]); else { fctx.moveTo(p[0], p[1]); pen = true; }
      }
      fctx.stroke(); fctx.setLineDash([]);
      const k = reduce ? 0.5 : ((t + F.offset) % F.period) / F.period;
      const p = pt(k), q = pt(Math.min(1, k + 0.01));
      if (p && q) {
        const ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
        fctx.globalAlpha = 0.95 * flightA;
        fctx.save(); fctx.translate(p[0], p[1]); fctx.rotate(ang); fctx.scale(1.5, 1.5);
        fctx.fillStyle = '#ffffff';
        fctx.beginPath(); fctx.moveTo(6, 0); fctx.lineTo(-4, -4); fctx.lineTo(-2, 0); fctx.lineTo(-4, 4); fctx.closePath(); fctx.fill();
        fctx.restore();
      }
    }
    fctx.globalAlpha = 1;
  }

  /* the stars only twinkle and drift slowly, so half the frames are enough (all of them for a shooting star) */
  const SPACE_MS = reduce ? 500 : 30;
  let spaceAt = -Infinity;
  function frame(t) {
    if (shooting || t - spaceAt > SPACE_MS) { spaceAt = t; drawSpace(t); }
    drawFx(t);
    requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', resize);
  requestAnimationFrame(frame);

  return {
    refresh() { buildLights(); buildFlights(); },
    set on(v) { on = v; spaceAt = -Infinity; },
    get on() { return on; },
  };
}
