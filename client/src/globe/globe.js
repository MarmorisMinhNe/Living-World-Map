import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import { clamp, angDist } from '../lib/util.js';
import { drawFlag, drawNature, drawNatureLabels } from './highlight.js';
import { packShape, trace, viewOf } from './outline.js';

/** Where the sun is overhead right now, as [longitude, latitude]. Accurate to well under a degree. */
export function subsolarPoint(date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = (date.getTime() - start) / 864e5;
  const g = (2 * Math.PI / 365) * (day - 1);
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  let lon = -(utcMin + eqTime - 720) / 4;
  lon = ((lon + 540) % 360) - 180;
  return [lon, (decl * 180) / Math.PI];
}

/*
 * The 3D globe, drawn on a canvas with an orthographic projection.
 * - Spins slowly on its own; stops while the pointer is over it, while dragging, and while a country is open.
 * - Drag to turn it, scroll or pinch to zoom.
 * - While it moves it draws a lighter copy of the borders so it stays smooth; at rest it draws full detail.
 * - It starts as an empty ocean. showLand() makes the light countries pop up one after another, prepareDetail()
 *   gets the detailed shapes ready in small steps meanwhile, and goLive() makes the countries clickable.
 * Callbacks: onHover(feature|null, [x, y]), onClick(feature|null), onPinHover(name, [x, y]) and onPinClick() for the capital badge.
 */
const BALL_MS = 500, WAVE_MS = 1100, POP_MS = 420, SETTLE_MS = 500; // the loading animation, step by step
const keyOf = (f) => f.id || f.properties.name;
const isIce = (g) => g.id === '010'; // Antarctica is drawn as ice, not a country
const collection = (geometries) => ({ type: 'GeometryCollection', geometries });
/** Let the browser draw and answer clicks before carrying on. */
const breathe = () => new Promise((resolve) => { setTimeout(resolve); });

/** A property worked out the first time it is read, then kept. */
function lazy(o, name, make) {
  Object.defineProperty(o, name, { configurable: true, enumerable: true, get() { const value = make(); Object.defineProperty(o, name, { value, enumerable: true, writable: true }); return value; } });
}
/** A circle on the sphere that holds the whole country (bc its centre, br its radius), to skip countries out of view. */
function addCircle(f) {
  const rings = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : f.geometry.coordinates;
  let x = 0, y = 0, z = 0;
  for (const ring of rings) for (const [lon, lat] of ring) {
    const a = lon * Math.PI / 180, b = lat * Math.PI / 180, c = Math.cos(b);
    x += c * Math.cos(a); y += c * Math.sin(a); z += Math.sin(b);
  }
  f.bc = [Math.atan2(y, x) * 180 / Math.PI, Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI];
  let br = 0;
  for (const ring of rings) for (let i = 0; i < ring.length; i += 3) br = Math.max(br, angDist(f.bc, ring[i]));
  f.br = br + 0.01;
}
/** Everything else a country needs. Only worked out when it is used, because all of it at once froze the page. */
function addDetails(f) {
  addCircle(f);
  /* Zoom target: the largest piece plus nearby pieces (France, not French Guiana). */
  lazy(f, 'pieces', () => {
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    return polys.map((c) => ({ type: 'Polygon', coordinates: c })).map((g) => ({ g, a: d3.geoArea(g), c: d3.geoCentroid(g) })).sort((a, b) => b.a - a.a);
  });
  lazy(f, 'main', () => f.pieces[0].g);
  lazy(f, 'focusParts', () => {
    const main = f.pieces[0], reach = Math.sqrt(main.a) * 1.6 + 0.02;
    return f.pieces.filter((p) => p === main || d3.geoDistance(p.c, main.c) < reach).map((p) => p.g);
  });
  lazy(f, 'center', () => d3.geoCentroid({ type: 'MultiPolygon', coordinates: f.focusParts.map((g) => g.coordinates) }));
  lazy(f, 'bounds', () => d3.geoBounds(f));
  lazy(f, 'area', () => d3.geoArea(f));
}

export function createGlobe(canvas, { reduce, onHover, onClick, onPinHover, onPinClick, onPlaceHover, onPlaceClick, onCoords }) {
  const ctx = canvas.getContext('2d');
  /* Arctic sea ice: a solid white cap with a ragged edge (like the real winter ice), plus a few faint rings that soften it */
  const iceRadius = (lon) => { const t = lon * Math.PI / 180; return 19 + 3.5 * Math.sin(3 * t + 0.6) + 2 * Math.sin(7 * t + 2.1) + 1.2 * Math.sin(13 * t); };
  const iceShape = (grow) => packShape({ type: 'Polygon', coordinates: [d3.range(-180, 180.01, 2).map((lon) => [lon, 90 - (iceRadius(lon) + grow)])] });
  const arcticIce = iceShape(0), arcticCore = iceShape(-6);
  const graticule = packShape(d3.geoGraticule10());

  /* The countries being drawn: first the light shapes, then (after goLive) the detailed ones, each with its light
     copy (Natural Earth 1:110m) for drawing while the globe moves. Tiny islands missing from the light map simply
     don't draw for that moment. */
  let full = [], greenland = null, live = false;
  const lightShapes = new Map();            // country key, 'borders' or 'ant' -> prepared light outline
  let next = null;                          // the detailed shapes, waiting for goLive()
  let antarctica = null, fullBorders = null;

  const projection = d3.geoOrthographic().clipAngle(90).precision(0.6);
  const path = d3.geoPath(projection, ctx);
  const pathTo = d3.geoPath(projection); // draws into a Path2D, given with .context()
  const toPath2D = (shape) => { const p2 = new Path2D(); pathTo.context(p2)(shape); return p2; };

  /* Outlines, projected once per view and kept as Path2D, so redraws that don't move the globe (hover, glow,
     the capital badge) cost almost nothing. While the globe moves we draw the lighter 1:110m outlines. When it
     stops, the detailed 1:50m outlines are built a few countries per frame (about 6 ms at a time), then swapped
     in, so there is no freeze at the end of a zoom. */
  let viewKey = '', globeView = null;
  let light = { key: '', paths: new Map() };
  let detail = { key: '', list: [], i: 0, paths: new Map(), borders: null, ant: null, ready: false };
  function lightPath(f) {
    if (light.key !== viewKey) light = { key: viewKey, paths: new Map() };
    let p2 = light.paths.get(f);
    if (!p2) {
      const shape = lightShapes.get(typeof f === 'string' ? f : keyOf(f));
      if (shape) trace(p2 = new Path2D(), shape, globeView); else p2 = toPath2D(f);
      light.paths.set(f, p2);
    }
    return p2;
  }
  /** The outline to draw for a country (or 'borders', 'ant'): detailed once it's built for this view, else light. */
  function outline(f) {
    if (!moving && detail.ready && detail.key === viewKey) {
      const p2 = f === 'borders' ? detail.borders : f === 'ant' ? detail.ant : detail.paths.get(f);
      if (p2) return p2;
    }
    return lightPath(f);
  }
  function buildDetail(budgetMs) {
    const t0 = performance.now();
    apply(); projection.precision(0.6);
    while (detail.i < detail.list.length && performance.now() - t0 < budgetMs) { const f = detail.list[detail.i++]; detail.paths.set(f, toPath2D(f)); }
    if (detail.i >= detail.list.length && !detail.ant && performance.now() - t0 < budgetMs) detail.ant = toPath2D(antarctica);
    if (detail.ant && !detail.borders && performance.now() - t0 < budgetMs) detail.borders = toPath2D(fullBorders);
    if (detail.borders) { detail.ready = true; dirty = true; }
  }
  let W = 0, H = 0, dpr = 1, base = 1;
  let view = { x: 0, y: 0, w: 0, h: 0 };
  let rot = [-105, -12, 0];                 // start over Asia
  let scale = 1;                            // multiple of the base (whole-globe) size
  let hovered = null, selected = null, selectedFill = '#ffcf5c', pin = null, label = null;
  let places = [], activePlace = null, hoverPlace = null, placeBoxes = [], mark = null;
  let second = null, secondFill = '#3d9be0', label2 = null; // the other country in a comparison
  /* how the picked countries look: { mode: 'flag' | 'nature', flag, nature, water, at } (see highlight.js) */
  let art = null, art2 = null, artFading = false;
  let glowF = null, glowFill = '#ffd25c', glowAt = 0;          // a neighbour lit up from the panel
  /* True size: a copy of a country's outline moved over the sphere. Moving it along the globe keeps its real size,
     unlike a flat map. { f, fill, at: [lon, lat], shape, carrying, onMove } */
  let ghost = null;
  /* History mode draws its own layers: { under(env), over(env), hit(x, y), hover(item, xy), click(item), busy() } */
  let overlay = null;
  let sunLL = [0, 0], showNight = true, showDecor = true;
  function updateNight() { sunLL = subsolarPoint(); dirty = true; }
  /* Night is worked out per pixel on a small offscreen image (a quarter of the screen size) and stretched over
     the globe in one draw. That gives a perfectly smooth twilight and costs about a millisecond a frame,
     where stacking many shaded circles made zooming slow. */
  const nightCanvas = document.createElement('canvas');
  const nctx = nightCanvas.getContext('2d');
  let nightImg = null;
  function drawNight(cx, cy, R, alpha) {
    const STEP = 4;
    const x0 = Math.max(0, Math.floor((cx - R) / STEP) * STEP), y0 = Math.max(0, Math.floor((cy - R) / STEP) * STEP);
    const x1 = Math.min(W, cx + R), y1 = Math.min(H, cy + R);
    if (x1 <= x0 || y1 <= y0) return;
    const w = Math.ceil((x1 - x0) / STEP) + 1, h = Math.ceil((y1 - y0) / STEP) + 1;
    if (nightCanvas.width !== w || nightCanvas.height !== h) { nightCanvas.width = w; nightCanvas.height = h; nightImg = null; }
    if (!nightImg) nightImg = nctx.createImageData(w, h);
    const data = nightImg.data;
    /* the sun's direction in view space: x right, y up, z towards us */
    const [sl, sp] = d3.geoRotation(rot)(sunLL).map((d) => d * Math.PI / 180);
    const sx = Math.cos(sp) * Math.sin(sl), sy = Math.sin(sp), sz = Math.cos(sp) * Math.cos(sl);
    for (let j = 0; j < h; j++) {
      const v = (cy - (y0 + j * STEP)) / R;
      for (let i = 0; i < w; i++) {
        const u = (x0 + i * STEP - cx) / R;
        const q = 1 - u * u - v * v;
        const k = (j * w + i) * 4;
        /* a little past the edge too, so the stretched image has no light seam at the rim (the clip cuts it) */
        const z = Math.sqrt(Math.max(0, q));
        const cosSun = u * sx + v * sy + z * sz;
        let d = (0.06 - cosSun) / 0.34; // twilight from about 3° above the horizon to 17° below
        d = d <= 0 ? 0 : d >= 1 ? 1 : d * d * (3 - 2 * d);
        data[k] = 2; data[k + 1] = 8; data[k + 2] = 28; data[k + 3] = d * 230; // up to 90% dark on the night side
      }
    }
    nctx.putImageData(nightImg, 0, 0);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.imageSmoothingEnabled = true; ctx.globalAlpha = alpha;
    ctx.drawImage(nightCanvas, x0, y0, w * STEP, h * STEP);
    ctx.restore();
  }
  let spinning = !reduce, dragging = false, flying = false, resumeAt = 0;
  let dirty = true, moving = false, lastMove = 0;

  /* ---------- loading animation: the ocean fades in, countries pop up outwards from the middle, then ice and night ---------- */
  const born = performance.now();
  let landAt = Infinity, delays = new Map(), introOver = false, tellIntro;
  const introDone = new Promise((resolve) => { tellIntro = resolve; });
  const step01 = (now, from, dur) => (reduce ? +(now >= from) : clamp((now - from) / dur, 0, 1));
  /** The light map has arrived: colour it and start the countries appearing. */
  function showLand(lightTopo, fillOf) {
    const all = lightTopo.objects.countries.geometries;
    const geoms = all.filter((g) => !isIce(g));
    full = topojson.feature(lightTopo, collection(geoms)).features;
    const vc = [-rot[0], -rot[1]];
    for (const f of full) {
      addCircle(f);
      f.light = f; f.fill = fillOf(f);
      lightShapes.set(keyOf(f), packShape(f.geometry));
      delays.set(keyOf(f), clamp(angDist(f.bc, vc) / (Math.PI / 2), 0, 1) * WAVE_MS);
    }
    greenland = full.find((f) => f.id === '304');
    lightShapes.set('borders', packShape(topojson.mesh(lightTopo, collection(geoms), (a, b) => a !== b)));
    for (const f of topojson.feature(lightTopo, collection(all.filter(isIce))).features) lightShapes.set('ant', packShape(f.geometry));
    landAt = performance.now();
    dirty = true;
  }
  /** Decode the detailed map a few milliseconds at a time, so the animation keeps running. */
  async function prepareDetail(topo) {
    const all = topo.objects.countries.geometries, geoms = all.filter((g) => !isIce(g));
    const list = [];
    let t0 = performance.now();
    for (const g of geoms) {
      if (performance.now() - t0 > 6) { await breathe(); t0 = performance.now(); }
      const f = topojson.feature(topo, g);
      addDetails(f);
      list.push(f);
    }
    await breathe();
    fullBorders = topojson.mesh(topo, collection(geoms), (a, b) => a !== b);
    antarctica = topojson.feature(topo, collection(all.filter(isIce)));
    next = list;
  }
  /** Swap in the detailed countries. From here on they can be hovered and clicked. */
  function goLive() {
    const lights = new Map(full.map((f) => [keyOf(f), f]));
    for (const f of next) { f.light = lights.get(keyOf(f)) || null; f.fill = f.light?.fill; }
    full = next; next = null; live = true;
    greenland = full.find((f) => f.id === '304');
    light = { key: '', paths: new Map() };
    detail = { key: '', list: [], i: 0, paths: new Map(), borders: null, ant: null, ready: false };
    dirty = true;
    warmUp();
  }
  /** Work out the rest in quiet moments, so the first hover and the first click don't have to wait for it. */
  async function warmUp() {
    await introDone;
    let t0 = performance.now();
    for (const f of full) {
      if (performance.now() - t0 > 4) { await breathe(); t0 = performance.now(); }
      void f.bounds;
      if (performance.now() - t0 > 4) { await breathe(); t0 = performance.now(); }
      void f.center;
    }
  }

  function resize(area) {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    view = area || { x: 0, y: 0, w: W, h: H };
    base = Math.min(W, H) * (W < 700 ? 0.46 : 0.42);
    dirty = true;
  }
  function setArea(area) { view = area; dirty = true; }
  function apply() {
    projection.rotate(rot).scale(base * scale).translate([view.x + view.w / 2, view.y + view.h / 2]);
  }

  function draw() {
    apply();
    /* coarser curve smoothing for the light outlines: at high zoom the fine setting adds thousands of points */
    projection.precision(2.5);
    const now = performance.now();
    viewKey = `${rot.map((v) => v.toFixed(4))},${scale.toFixed(5)},${projection.translate().map((v) => v.toFixed(1))},${W},${H}`;
    const r = base * scale, [cx, cy] = projection.translate();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    globeView = viewOf(rot, r, cx, cy);
    const ball = step01(now, born, BALL_MS);
    const settle = introOver ? 1 : step01(now, landAt + WAVE_MS + POP_MS * 0.5, SETTLE_MS); // borders, ice and night
    canvas.style.opacity = ball < 1 ? d3.easeCubicOut(ball) : '';

    /* soft atmosphere ring */
    const glow = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.12);
    glow.addColorStop(0, 'rgba(120,210,255,0.35)');
    glow.addColorStop(1, 'rgba(120,210,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2); ctx.fill();

    /* ocean, lit from the upper left */
    const sea = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    sea.addColorStop(0, '#1d7fa6'); sea.addColorStop(1, '#073550');
    ctx.fillStyle = sea;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    if (scale < 6) { ctx.beginPath(); trace(ctx, graticule, globeView); ctx.strokeStyle = 'rgba(160,220,240,0.10)'; ctx.lineWidth = 0.7; ctx.stroke(); }

    /* polar ice: Arctic sea ice fading out at its edge, and Antarctica as an ice sheet */
    if (showDecor && settle > 0) {
      ctx.globalAlpha = settle;
      /* soft edge from two wide, faint strokes (a blur filter here made every frame slow) */
      ctx.beginPath(); trace(ctx, arcticIce, globeView);
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(226,240,249,0.09)';
      ctx.lineWidth = Math.max(6, r * 0.05); ctx.stroke();
      ctx.lineWidth = Math.max(3, r * 0.025); ctx.stroke();
      ctx.fillStyle = 'rgba(226,240,249,0.80)'; ctx.fill();
      ctx.beginPath(); trace(ctx, arcticCore, globeView); ctx.fillStyle = 'rgba(244,250,253,0.55)'; ctx.fill();
      const ant = outline('ant');
      ctx.fillStyle = '#eef6fb'; ctx.fill(ant);
      ctx.strokeStyle = 'rgba(160,200,220,0.6)'; ctx.lineWidth = 0.6; ctx.stroke(ant);
      ctx.globalAlpha = 1;
    }

    /* skip countries that can't be on screen: behind the globe, or outside the window when zoomed in */
    const vc = [-rot[0], -rot[1]];
    const D = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy));
    const vis = D >= r ? Math.PI / 2 : Math.asin(D / r);
    /* Countries that share a colour go into one path and are filled at once: a handful of fills instead of
       250 makes every frame much cheaper. */
    const shown = [];
    for (const f of full) {
      if (angDist(f.bc, vc) > vis + f.br) continue;
      /* tiny islands missing from the light map only show once the detailed outlines are ready */
      if (!f.light && f !== selected && f !== second && !(detail.ready && detail.key === viewKey && !moving)) continue;
      shown.push(f);
      const picked = f === selected || f === second;
      ctx.fillStyle = f === hovered && !picked ? '#fff1b8' : f === selected ? selectedFill : f === second ? secondFill : f.fill;
      ctx.globalAlpha = selected && !picked ? 0.72 : 1;
      if (!introOver) { popUp(f, now); continue; }
      ctx.fill(outline(f));
    }
    ctx.globalAlpha = 1;
    artFading = false;
    const vcFacing = (lon, lat) => angDist([lon, lat], vc) < Math.PI / 2 - 0.01;
    for (const [f, a] of [[selected, art], [second, art2]]) {
      if (!f || !a || !(a.mode === 'flag' ? a.flag : a.nature)) continue;
      const alpha = reduce ? 1 : Math.min(1, (performance.now() - a.at) / 450);
      if (alpha < 1) artFading = true;
      ctx.save();
      ctx.clip(outline(f));
      if (a.mode === 'flag') drawFlag(ctx, a.flag, pathTo.bounds(f.main), alpha);
      else drawNature(ctx, a.nature, a.water, { proj: projection, facing: vcFacing, r, path, alpha });
      ctx.restore();
    }
    /* once still, start building the detailed outlines for this view */
    if (live && !moving && detail.key !== viewKey) detail = { key: viewKey, list: shown, i: 0, paths: new Map(), borders: null, ant: null, ready: false };
    /* Greenland is almost all ice sheet: frost it over, unless it's picked or hovered */
    if (showDecor && greenland && greenland !== hovered && greenland !== selected && greenland !== second) {
      ctx.globalAlpha = settle; ctx.fillStyle = 'rgba(238,246,251,0.82)'; ctx.fill(outline(greenland)); ctx.globalAlpha = 1;
    }
    /* a neighbour lit up from the panel: fades in, then breathes gently */
    if (glowF && glowF !== selected) {
      const t = (performance.now() - glowAt) / 1000;
      const a = Math.min(1, t / 0.25) * (reduce ? 0.9 : 0.72 + 0.23 * Math.sin(t * 4.5));
      ctx.save();
      ctx.shadowColor = glowFill; ctx.shadowBlur = 18;
      ctx.globalAlpha = a; ctx.fillStyle = glowFill; ctx.fill(outline(glowF));
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(37,72,90,0.75)'; ctx.lineWidth = 0.5;
    if (settle > 0) { ctx.globalAlpha = settle; ctx.stroke(outline('borders')); ctx.globalAlpha = 1; }
    const env = overlay && { ctx, path, projection, r, cx, cy, W, H, scale, rot, moving, facing: (ll) => angDist(ll, vc) < Math.PI / 2 - 0.02 };
    if (overlay) overlay.under(env);

    if (glowF && glowF !== selected) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8; ctx.stroke(outline(glowF)); }
    if (hovered) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke(outline(hovered)); }
    for (const f of [selected, second]) if (f) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4; ctx.stroke(outline(f)); }

    if (ghost?.shape) {
      ctx.beginPath(); path(ghost.shape);
      ctx.globalAlpha = 0.8; ctx.fillStyle = ghost.fill; ctx.fill(); ctx.globalAlpha = 1;
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    }

    /* night side, from the real position of the sun */
    if (showNight && settle > 0) drawNight(cx, cy, r, settle);

    /* rim shading so it reads as a ball */
    const rim = ctx.createRadialGradient(cx, cy, r * 0.82, cx, cy, r);
    rim.addColorStop(0, 'rgba(0,0,0,0)'); rim.addColorStop(1, 'rgba(0,15,30,0.22)');
    ctx.fillStyle = rim;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    const facing = (ll) => angDist(ll, [-rot[0], -rot[1]]) < Math.PI / 2 - 0.02;
    if (selected && art?.mode === 'nature' && art.nature) {
      drawNatureLabels(ctx, art.nature, { proj: projection, facing: (lon, lat) => facing([lon, lat]), r, alpha: reduce ? 1 : Math.min(1, (performance.now() - art.at) / 450) });
    }
    for (const lb of [label, label2]) if (lb && selected && scale > 1.6 && facing(lb.ll)) {
      const [x, y] = projection(lb.ll);
      ctx.font = '800 15px Archivo, sans-serif';
      ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,248,230,0.85)'; ctx.strokeText(lb.text, x, y);
      ctx.fillStyle = '#10222e'; ctx.fillText(lb.text, x, y);
    }
    if (ghost?.shape && facing(ghost.at)) {
      const [x, y] = projection(ghost.at);
      ctx.font = '800 14px Archivo, sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(16,34,46,0.8)'; ctx.strokeText(ghost.text, x, y);
      ctx.fillStyle = '#ffffff'; ctx.fillText(ghost.text, x, y);
    }
    /* places of interest: small badges once you zoom in (always for the open one), plus a typed-in coordinate mark */
    placeBoxes = [];
    if (activePlace?.shapeGeo) {
      ctx.beginPath(); path(activePlace.shapeGeo);
      ctx.fillStyle = 'rgba(180,140,255,0.12)'; ctx.fill();
      ctx.setLineDash([7, 5]); ctx.strokeStyle = 'rgba(214,190,255,0.95)'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    }
    for (const P of places) {
      const active = P === activePlace;
      if (!active && scale < 2.4) continue;
      const ll = [P.ll[1], P.ll[0]];
      if (!facing(ll)) continue;
      const [x, y] = projection(ll);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const rr = active ? 11 : P === hoverPlace ? 9 : 7.5;
      ctx.save();
      ctx.globalAlpha = active ? 1 : clamp((scale - 2.4) / 0.8, 0, 1);
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 5;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fillStyle = P.color; ctx.fill();
      ctx.restore();
      ctx.globalAlpha = active ? 1 : clamp((scale - 2.4) / 0.8, 0, 1);
      ctx.lineWidth = 1.8; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(rr * 1.15)}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(P.glyph, x, y + 0.5);
      ctx.textBaseline = 'alphabetic';
      if (active || P === hoverPlace || scale >= 4) {
        ctx.font = `700 ${active ? 14 : 12.5}px Inter, sans-serif`; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(8,24,36,0.85)'; ctx.strokeText(P.name, x + rr + 5, y + 4.5);
        ctx.fillStyle = '#ffffff'; ctx.fillText(P.name, x + rr + 5, y + 4.5);
      }
      ctx.globalAlpha = 1;
      placeBoxes.push({ P, x, y, r: rr + 5 });
    }
    if (mark && facing(mark.ll)) {
      const [x, y] = projection(mark.ll);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.moveTo(x - 15, y); ctx.lineTo(x - 4, y); ctx.moveTo(x + 4, y); ctx.lineTo(x + 15, y); ctx.moveTo(x, y - 15); ctx.lineTo(x, y - 4); ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 15); ctx.stroke();
      ctx.fillStyle = '#ff7a45'; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = '700 13px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(8,24,36,0.85)'; ctx.strokeText(mark.text, x + 18, y + 4.5);
      ctx.fillStyle = '#fff'; ctx.fillText(mark.text, x + 18, y + 4.5);
    }
    if (pin) pin.box = null;
    if (pin && facing(pin.ll)) {
      /* the capital: a star badge with its name, which can be clicked for the city panel */
      const [x, y] = projection(pin.ll);
      const big = pin.hover || pin.open;
      const rr = big ? 11 : 9;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fillStyle = pin.open ? '#ffcf5c' : '#ff7a45'; ctx.fill();
      ctx.restore();
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? rr * 0.27 : rr * 0.62;
        ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
      }
      ctx.closePath(); ctx.fillStyle = pin.open ? '#7a3b00' : '#ffffff'; ctx.fill();
      ctx.font = `700 ${big ? 14 : 13}px Inter, sans-serif`; ctx.textAlign = 'left';
      const tw = ctx.measureText(pin.text).width;
      ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff8e6'; ctx.strokeText(pin.text, x + rr + 5, y + 4.5);
      ctx.fillStyle = '#10222e'; ctx.fillText(pin.text, x + rr + 5, y + 4.5);
      if (big) { ctx.fillRect(x + rr + 5, y + 7, tw, 1.5); }
      pin.box = { x, y, r: rr + 5, x2: x + rr + 8 + tw, y1: y - 10, y2: y + 10 };
    }
    if (overlay) overlay.over(env);
    dirty = false;
    if (!introOver && ball === 1 && settle === 1) { introOver = true; dirty = true; tellIntro(); }
  }
  /** One country during the loading animation: it grows a little past its size, settles, and flashes as it lands. */
  function popUp(f, now) {
    const t = step01(now, landAt + (delays.get(keyOf(f)) ?? WAVE_MS), POP_MS);
    if (t <= 0) return;
    const shape = outline(f), a = ctx.globalAlpha;
    if (t === 1) { ctx.fill(shape); return; }
    const [x, y] = projection(f.bc) || [0, 0], k = 0.55 + 0.45 * d3.easeBackOut(t);
    ctx.save();
    ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y);
    ctx.globalAlpha = a * Math.min(1, t * 2.5); ctx.fill(shape);
    ctx.globalAlpha = a * 0.6 * (1 - t); ctx.fillStyle = '#fff1b8'; ctx.fill(shape);
    ctx.restore();
  }

  /* ---------- interaction: d3.zoom gives drag, wheel and pinch in one ---------- */
  let lastT = d3.zoomIdentity;
  const zoom = d3.zoom().scaleExtent([0.8, 40]).clickDistance(4)
    .on('start', (e) => { if (e.sourceEvent) { dragging = true; spinning = false; flying = false; } })
    .on('zoom', (e) => {
      const t = e.transform;
      if (e.sourceEvent) {
        /* A scroll or pinch changes k; d3 also shifts x/y to zoom around the pointer, which on a globe
           would turn it. So zooming only changes the size, and only a plain drag turns the globe. */
        if (Math.abs(t.k - lastT.k) > 1e-9) {
          scale = t.k;
        } else {
          const sens = 75 / (base * scale);
          rot = [rot[0] + (t.x - lastT.x) * sens, clamp(rot[1] - (t.y - lastT.y) * sens, -85, 85), 0];
        }
        markMoving();
      }
      lastT = t;
    })
    .on('end', () => { dragging = false; resumeAt = performance.now() + 4000; });
  const sel = d3.select(canvas).call(zoom).on('dblclick.zoom', null);
  /* Keep d3.zoom's idea of the scale in step when we change it ourselves. */
  const syncZoom = () => { lastT = d3.zoomIdentity.scale(scale); sel.property('__zoom', lastT); };

  function featureAt(x, y) {
    const ll = projection.invert([x, y]);
    if (!ll || d3.geoDistance(ll, [-rot[0], -rot[1]]) > Math.PI / 2) return null;
    return featureAtLL(ll);
  }
  function featureAtLL(ll) {
    if (!live) return null; // still loading
    for (const f of full) {
      const b = f.bounds;
      const inLon = b[0][0] <= b[1][0] ? ll[0] >= b[0][0] && ll[0] <= b[1][0] : ll[0] >= b[0][0] || ll[0] <= b[1][0];
      if (inLon && ll[1] >= b[0][1] && ll[1] <= b[1][1] && d3.geoContains(f, ll)) return f;
    }
    return null;
  }

  canvas.addEventListener('pointermove', (e) => {
    if (ghost?.carrying && !dragging) {
      const ll = projection.invert([e.offsetX, e.offsetY]);
      if (ll && d3.geoDistance(ll, [-rot[0], -rot[1]]) < Math.PI / 2) moveGhost(ll);
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (dragging || e.pointerType === 'touch') return;
    if (onCoords) {
      const ll = projection.invert([e.offsetX, e.offsetY]);
      onCoords(ll && angDist(ll, [-rot[0], -rot[1]]) < Math.PI / 2 ? [ll[1], ll[0]] : null);
    }
    const oh = overlay?.hit(e.offsetX, e.offsetY);
    overlay?.hover(oh || null, [e.offsetX, e.offsetY]);
    if (oh) {
      if (hovered) { hovered = null; dirty = true; onHover(null); }
      canvas.style.cursor = 'pointer';
      return;
    }
    const hp = placeHit(e.offsetX, e.offsetY);
    if (hp !== hoverPlace) { hoverPlace = hp; dirty = true; }
    if (hp) {
      if (hovered) { hovered = null; dirty = true; }
      canvas.style.cursor = 'pointer';
      onPlaceHover?.(hp, [e.offsetX, e.offsetY]);
      return;
    }
    const onPin = pinHit(e.offsetX, e.offsetY);
    if (pin && onPin !== !!pin.hover) { pin.hover = onPin; dirty = true; }
    if (onPin) {
      if (hovered) { hovered = null; dirty = true; }
      canvas.style.cursor = 'pointer';
      onPinHover?.(pin.text, [e.offsetX, e.offsetY]);
      return;
    }
    const f = featureAt(e.offsetX, e.offsetY);
    if (f !== hovered) { hovered = f; dirty = true; if (!f) resumeAt = performance.now() + 1500; }
    canvas.style.cursor = f ? 'pointer' : 'grab';
    onHover(f, [e.offsetX, e.offsetY]);
  });
  canvas.addEventListener('pointerleave', () => {
    resumeAt = performance.now() + 1500;
    if (hovered) { hovered = null; dirty = true; }
    if (pin?.hover) { pin.hover = false; dirty = true; }
    if (hoverPlace) { hoverPlace = null; dirty = true; }
    onCoords?.(null);
    overlay?.hover(null);
    onHover(null);
  });
  canvas.addEventListener('click', (e) => {
    if (ghost) {
      /* carrying: drop it here. Not carrying: a click on the outline picks it up again (a tap on a phone moves it). */
      const ll = projection.invert([e.offsetX, e.offsetY]);
      if (!ll || d3.geoDistance(ll, [-rot[0], -rot[1]]) > Math.PI / 2) return;
      if (ghost.carrying) { moveGhost(ll); ghost.carrying = false; }
      else if (e.pointerType === 'touch' || (ghost.shape && d3.geoContains(ghost.shape, ll))) { ghost.carrying = e.pointerType !== 'touch'; moveGhost(ll); }
      if (!ghost.carrying) faceGhost();
      ghost.onMove?.(ghost.carrying, ghost.carrying ? null : featureAtLL(ghost.at));
      return;
    }
    const oh = overlay?.hit(e.offsetX, e.offsetY);
    if (oh) { overlay.click(oh); return; }
    const hp = placeHit(e.offsetX, e.offsetY);
    if (hp) { onPlaceClick?.(hp); return; }
    if (pinHit(e.offsetX, e.offsetY)) { onPinClick?.(); return; }
    onClick(featureAt(e.offsetX, e.offsetY));
  });
  function placeHit(x, y) {
    let best = null, bd = Infinity;
    for (const b of placeBoxes) { const d = Math.hypot(x - b.x, y - b.y); if (d <= b.r && d < bd) { bd = d; best = b.P; } }
    return best;
  }
  /** Is the point on the capital badge or its name? (A little generous, so it's easy to hit with a finger.) */
  function pinHit(x, y) {
    const b = pin?.box;
    if (!b) return false;
    return Math.hypot(x - b.x, y - b.y) <= b.r + 4 || (x >= b.x && x <= b.x2 && y >= b.y1 && y <= b.y2);
  }

  /* Turn the globe so the dropped outline faces us straight on. Near the edge of a globe everything looks tilted
     and squeezed, so only a face-on view lets you compare sizes by eye. Zooms so the outline fills about half the view. */
  function faceGhost() {
    const parts = ghost.shape.coordinates.map((c) => ({ type: 'Polygon', coordinates: c }));
    let maxD = 0.01;
    for (const g of parts) for (const ring of g.coordinates) {
      const stepN = Math.max(1, Math.floor(ring.length / 120));
      for (let i = 0; i < ring.length; i += stepN) maxD = Math.max(maxD, d3.geoDistance(ghost.at, ring[i]));
    }
    const room = Math.min(view.w, view.h) * 0.32;
    flyTo(ghost.at, clamp(room / (base * Math.sin(Math.min(maxD * 2.6, 1.4))), 1, 40), 800);
  }

  /* Move every point of the outline by the same turn of the sphere that takes its centre to `to`. */
  function moveGhost(to) {
    const from = ghost.f.center;
    const there = d3.geoRotation([-from[0], -from[1]]);
    const back = d3.geoRotation([-to[0], -to[1]]);
    const mv = (p) => back.invert(there(p));
    ghost.at = to;
    ghost.shape = { type: 'MultiPolygon', coordinates: ghost.f.focusParts.map((g) => g.coordinates.map((ring) => ring.map(mv))) };
    dirty = true;
  }

  function markMoving() { moving = true; lastMove = performance.now(); dirty = true; }

  /* ---------- fly to a place ---------- */
  function flyTo(lonlat, targetScale, dur = 1100) {
    spinning = false; flying = true;
    const r0 = rot.slice(), s0 = scale;
    const r1 = [-lonlat[0], clamp(-lonlat[1], -85, 85), 0];
    /* take the short way round */
    while (r1[0] - r0[0] > 180) r1[0] -= 360;
    while (r1[0] - r0[0] < -180) r1[0] += 360;
    const ir = d3.interpolate(r0, r1);
    const is = d3.interpolateNumber(s0, targetScale);
    const start = performance.now(), d = reduce ? 0 : dur;
    return new Promise((resolve) => {
      function step(now) {
        if (!flying) return resolve();
        const t = d ? d3.easeCubicInOut(clamp((now - start) / d, 0, 1)) : 1;
        rot = ir(t); scale = is(t);
        markMoving();
        if (t < 1) requestAnimationFrame(step); else { flying = false; syncZoom(); resolve(); }
      }
      requestAnimationFrame(step);
    });
  }

  /** Turn the country to face us and zoom so it fills about 70% of the free space. */
  function focusFeature(f) {
    let maxD = 0.01;
    for (const g of f.focusParts) for (const ring of g.coordinates) {
      const stepN = Math.max(1, Math.floor(ring.length / 120));
      for (let i = 0; i < ring.length; i += stepN) maxD = Math.max(maxD, d3.geoDistance(f.center, ring[i]));
    }
    const room = Math.min(view.w, view.h) * 0.36;
    const s = room / (base * Math.sin(Math.min(maxD, 1.4)));
    return flyTo(f.center, clamp(s, 1, 40));
  }
  function focusPoint(latlon) { return flyTo([latlon[1], latlon[0]], 12); }

  function select(f, fill) {
    if (f !== selected) art = null;
    selected = f; dirty = true;
    selectedFill = fill || '#ffcf5c';
    label = null; pin = null; second = null; label2 = null;
    if (f) {
      spinning = false;
      label = { ll: labelPoint(f), text: f.rec ? f.rec.name.toUpperCase() : '' };
    }
  }
  /** The second country of a comparison (call after select). */
  function selectSecond(f, fill) {
    if (f !== second) art2 = null;
    second = f; secondFill = fill || '#3d9be0'; dirty = true;
    label2 = f ? { ll: labelPoint(f), text: f.rec ? f.rec.name.toUpperCase() : '' } : null;
  }
  /** Turn and zoom so both countries are in view. */
  function focusPair(a, b) {
    const mid = d3.geoInterpolate(a.center, b.center)(0.5);
    let maxD = 0.05;
    for (const f of [a, b]) for (const g of f.focusParts) for (const ring of g.coordinates) {
      const stepN = Math.max(1, Math.floor(ring.length / 80));
      for (let i = 0; i < ring.length; i += stepN) maxD = Math.max(maxD, d3.geoDistance(mid, ring[i]));
    }
    const room = Math.min(view.w, view.h) * 0.4;
    return flyTo(mid, clamp(room / (base * Math.sin(Math.min(maxD, 1.4))), 1, 40));
  }
  /** Places of interest: [{ ll: [lat, lon], name, color, glyph, shape? }] */
  function setPlaces(list) { places = list; dirty = true; }
  function setActivePlace(P) {
    activePlace = P || null;
    if (P?.shape && !P.shapeGeo) {
      const ring = [...P.shape, P.shape[0]].map(([la, lo]) => [lo, la]);
      let g = { type: 'Polygon', coordinates: [ring] };
      if (d3.geoArea(g) > 2 * Math.PI) g = { type: 'Polygon', coordinates: [ring.slice().reverse()] };
      P.shapeGeo = g;
    }
    dirty = true;
  }
  function setMark(latlon, text) { mark = latlon ? { ll: [latlon[1], latlon[0]], text } : null; dirty = true; }
  function flyToPoint(latlon, z) { return flyTo([latlon[1], latlon[0]], z); }
  function setPin(latlon, text) { pin = latlon ? { ll: [latlon[1], latlon[0]], text } : null; dirty = true; }
  /** Mark the capital badge as open (its panel is showing). */
  function setPinOpen(open) { if (pin) { pin.open = open; dirty = true; } }
  /** Where the capital badge is on screen right now, or null. */
  const pinPoint = () => (pin?.box ? [pin.box.x, pin.box.y] : null);

  /* A label spot well inside the main shape (Vietnam's centroid lies in Laos). */
  function labelPoint(f) {
    const c = d3.geoCentroid(f.main);
    const ring = f.main.coordinates[0];
    if (d3.geoContains(f.main, c) && minDist(ring, c) > 0.02) return c;
    const b = d3.geoBounds(f.main);
    let best = c, bd = -1;
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
      const p = [b[0][0] + ((b[1][0] - b[0][0]) * i) / 20, b[0][1] + ((b[1][1] - b[0][1]) * j) / 20];
      if (!d3.geoContains(f.main, p)) continue;
      const d = minDist(ring, p);
      if (d > bd) { bd = d; best = p; }
    }
    return best;
  }
  function minDist(ring, p) {
    let m = Infinity;
    const stepN = Math.max(1, Math.floor(ring.length / 200));
    for (let i = 0; i < ring.length; i += stepN) m = Math.min(m, d3.geoDistance(p, ring[i]));
    return m;
  }

  /* ---------- main loop ---------- */
  function frame(now) {
    if (spinning && !hovered && !dragging && !flying && !selected && !ghost && !activePlace && !mark && !overlay) {
      rot[0] += 0.12; // about 7 degrees a second
      markMoving();
    } else if (!spinning && !selected && !ghost && !activePlace && !mark && !overlay && !dragging && !flying && !hovered && !reduce && resumeAt && now > resumeAt) {
      spinning = true;
    }
    if (moving && now - lastMove > 180) { moving = false; dirty = true; }
    if ((glowF && !reduce) || artFading || !introOver || overlay?.busy()) dirty = true;
    if (live && !moving && !dragging && !flying && detail.key === viewKey && !detail.ready) buildDetail(6);
    if (dirty) draw();
    requestAnimationFrame(frame);
  }

  resize();
  updateNight();
  setInterval(updateNight, 60e3);
  requestAnimationFrame(frame);

  return {
    /** The clickable countries: none until goLive(). */
    get features() { return live ? full : []; },
    setFills(fillOf) { if (live) for (const f of full) f.fill = fillOf(f); dirty = true; },
    showLand, prepareDetail, goLive, introDone,
    setNight(on) { showNight = on; dirty = true; },
    get night() { return showNight; },
    get decor() { return showDecor; },
    setDecor(on) { showDecor = on; dirty = true; },
    /** Start carrying a true-size outline of f; onMove(carrying) is told when it is dropped or picked up. */
    startGhost(f, fill, text, onMove) {
      ghost = { f, fill: fill || '#ffd25c', text, carrying: true, onMove, at: f.center, shape: null };
      moveGhost(f.center);
      spinning = false;
      if (scale > 1.6) flyTo([-rot[0], -rot[1]], 1.3, 700);
    },
    stopGhost() { ghost = null; dirty = true; },
    get ghost() { return !!ghost; },
    glow(f, fill) { if (f !== glowF) glowAt = performance.now(); glowF = f; glowFill = fill || '#ffd25c'; dirty = true; },
    /** How the picked country (which = 1) or the compared one (which = 2) looks; null for plain colour. */
    setArt(a, which = 1) {
      const prev = which === 2 ? art2 : art;
      const next = a ? { ...a, at: prev && prev.mode === a.mode ? prev.at : performance.now() } : null;
      if (which === 2) art2 = next; else art = next;
      dirty = true;
    },
    /** History mode's layers (see `overlay` above); null to remove. */
    setOverlay(o) { overlay = o || null; if (o) spinning = false; dirty = true; },
    redraw() { dirty = true; },
    flyToLL: (latlon, z, dur) => flyTo([latlon[1], latlon[0]], z, dur),
    resize, setArea, select, selectSecond, setPin, setPinOpen, pinPoint, setPlaces, setActivePlace, setMark, flyToPoint,
    recAt: (latlon) => featureAtLL([latlon[1], latlon[0]])?.rec || null, focusFeature, focusPair, focusPoint,
    reset() { select(null); setPin(null); flyTo([-rot[0], 12], 1, 900).then(() => { spinning = !reduce; }); },
    zoomBy(m) { flyTo([-rot[0], -rot[1]], clamp(scale * m, 0.8, 40), 350); resumeAt = performance.now() + 4000; },
    project: (ll) => { apply(); return projection(ll); },
    isFacing: (ll) => d3.geoDistance(ll, [-rot[0], -rot[1]]) < Math.PI / 2,
    state: () => ({ rot: rot.slice(), scale, base, projection, W, H }),
    isSpinning: () => spinning,
    hasSelection: () => !!selected,
  };
}
