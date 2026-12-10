/*
 * Small geometry helpers for scripts/build-history.mjs, kept apart so the tests can check them.
 * Shapes are GeoJSON Polygon or MultiPolygon in longitude/latitude degrees.
 */
import polygonClipping from 'polygon-clipping';

/** Every polygon of a geometry as a list of rings: [[ring, hole, …], …]. */
export const polygonsOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

/** Douglas-Peucker on one ring, tolerance in degrees. Keeps the ring closed. */
export function simplifyRing(ring, tol) {
  if (ring.length <= 4) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  /* a closed ring starts and ends on the same point, so split it at the point farthest from the start */
  let m = 1, md = -1;
  for (let i = 1; i < ring.length - 1; i++) { const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (d > md) { md = d; m = i; } }
  keep[m] = 1;
  const stack = [[0, m], [m, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = ring[a], [bx, by] = ring[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    let far = -1, fd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * ring[i][0] - dx * ring[i][1] + bx * ay - by * ax) / len;
      if (d > fd) { fd = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : null;
}

const round = (p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];

/** Simplify a whole shape, drop specks smaller than minArea (in square degrees), round to 3 decimals. */
export function simplifyShape(g, tol, minArea = 0) {
  const polys = [];
  for (const poly of polygonsOf(g)) {
    const rings = [];
    for (const [i, ring] of poly.entries()) {
      const s = simplifyRing(ring, tol);
      if (!s || Math.abs(planarArea(s)) < minArea) { if (i === 0) break; continue; }
      rings.push(s.map(round));
    }
    if (rings.length) polys.push(rings);
  }
  return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
}

/** Signed area of a ring in the plane (shoelace). */
export function planarArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return a / 2;
}

/* The sinusoidal projection keeps areas true (x = lon · cos lat), so area shares measured in it are fair
   everywhere, which plain longitude/latitude is not (a degree square near the pole is tiny). */
const sinu = (p) => [p[0] * Math.cos((p[1] * Math.PI) / 180), p[1]];
export const toEqualArea = (polys) => polys.map((poly) => poly.map((ring) => ring.map(sinu)));

/** Area of polygons already in equal-area coordinates: outer rings minus holes. */
export function areaOf(polys) {
  let a = 0;
  for (const poly of polys) poly.forEach((ring, i) => { a += (i === 0 ? 1 : -1) * Math.abs(planarArea(ring)); });
  return a;
}

export function bboxOf(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) for (const [x, y] of poly[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
const boxesMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * How much of each modern country a shape covers, as a share of the country's own area (0 to 1).
 * countries: [{ id, polys (equal-area), box, area }]. Shares under `min` are left out.
 */
export function coverShares(shape, countries, min = 0.005) {
  const polys = toEqualArea(polygonsOf(shape));
  if (!polys.length) return {};
  const box = bboxOf(polys);
  const out = {};
  for (const c of countries) {
    if (!c.area || !boxesMeet(box, c.box)) continue;
    let inter;
    try { inter = polygonClipping.intersection(polys, c.polys); } catch { continue; }
    const share = Math.min(1, areaOf(inter) / c.area);
    if (share >= min) out[c.id] = Math.round(share * 1000) / 1000;
  }
  return out;
}
