/*
 * A fast way to draw the globe's light outlines while it moves.
 *
 * d3-geo projects any shape correctly, but it does several trigonometric steps per point, and doing that for
 * the whole world on every frame was most of the cost of spinning the globe. Here each outline is turned once
 * into points on a unit sphere; after that, a frame needs only a few multiplications per point.
 * Points behind the globe are moved to its rim, so a country that is half round the edge is cut off there.
 * (That holds for shapes less than 90° across, which every country is.)
 */
const RAD = Math.PI / 180;
const MAX_STEP = 2.5 * RAD; // longer edges get points in between, so they follow the curve of the globe

function toUnit([lon, lat]) {
  const a = lon * RAD, b = lat * RAD, c = Math.cos(b);
  return [c * Math.cos(a), c * Math.sin(a), Math.sin(b)];
}

/** One line of [lon, lat] points as a flat array x, y, z, x, y, z... */
function pack(line) {
  const out = [];
  let p = null;
  for (const ll of line) {
    const q = toUnit(ll);
    if (p) {
      const ang = Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
      const n = Math.ceil(ang / MAX_STEP);
      for (let i = 1; i < n; i++) {
        const u = Math.sin((1 - i / n) * ang) / Math.sin(ang), v = Math.sin((i / n) * ang) / Math.sin(ang);
        out.push(p[0] * u + q[0] * v, p[1] * u + q[1] * v, p[2] * u + q[2] * v);
      }
    }
    out.push(q[0], q[1], q[2]);
    p = q;
  }
  return Float32Array.from(out);
}

/** Prepare a GeoJSON geometry (polygons or lines) for trace(). */
export function packShape(geometry) {
  const { type, coordinates: c } = geometry;
  if (type === 'Polygon') return { closed: true, lines: c.map(pack) };
  if (type === 'MultiPolygon') return { closed: true, lines: c.flat().map(pack) };
  return { closed: false, lines: (type === 'LineString' ? [c] : c).map(pack) };
}

/** The view for trace(): the globe turned by `rot` (as in d3's rotate), radius r, centred on cx, cy. */
export function viewOf(rot, r, cx, cy) {
  const lon = -rot[0] * RAD, lat = -rot[1] * RAD;
  return { sl: Math.sin(lon), cl: Math.cos(lon), sp: Math.sin(lat), cp: Math.cos(lat), r, cx, cy };
}

const NEAR = 0.35 ** 2; // points closer together than about a third of a pixel are skipped

/** Add a prepared shape to a canvas path (a context or a Path2D). */
export function trace(out, shape, { sl, cl, sp, cp, r, cx, cy }) {
  const ax = -sl, ay = cl;                              // screen right
  const bx = -sp * cl, by = -sp * sl, bz = cp;          // screen up
  const dx = cp * cl, dy = cp * sl, dz = sp;            // towards us
  for (const pts of shape.lines) {
    const n = pts.length;
    if (shape.closed) {
      let front = false;
      for (let i = 0; i < n && !front; i += 3) front = dx * pts[i] + dy * pts[i + 1] + dz * pts[i + 2] > 0;
      if (!front) continue;
    }
    let pen = false, hidden = false, hx = 0, hy = 0, lx = 0, ly = 0;
    for (let i = 0; i < n; i += 3) {
      const x = pts[i], y = pts[i + 1], z = pts[i + 2];
      let u = ax * x + ay * y, v = bx * x + by * y + bz * z;
      const back = dx * x + dy * y + dz * z <= 0;
      if (back) { const k = 1 / (Math.hypot(u, v) || 1); u *= k; v *= k; }
      const X = cx + r * u, Y = cy - r * v;
      if (!shape.closed && back) {
        /* a line ends at the rim, and starts again from there when it comes back */
        if (pen && !hidden) out.lineTo(X, Y);
        hidden = true; hx = X; hy = Y;
        continue;
      }
      if (!pen || hidden) {
        if (hidden) { out.moveTo(hx, hy); out.lineTo(X, Y); } else out.moveTo(X, Y);
        pen = true; hidden = false;
      } else {
        if ((X - lx) ** 2 + (Y - ly) ** 2 < NEAR && i < n - 3) continue;
        out.lineTo(X, Y);
      }
      lx = X; ly = Y;
    }
    if (shape.closed && pen) out.closePath();
  }
}
