import * as d3 from 'd3';
import { clamp, angDist } from '../lib/util.js';

/*
 * The only decoration for now: soft clouds drifting east around the globe, with their shadows.
 * Clouds sit at a longitude and latitude, so they turn with the globe; only the facing side is drawn.
 * They fade out as you zoom in (you "drop below" them). With reduced motion they stay still.
 */
export function startClouds(canvas, globe, { reduce }) {
  const ctx = canvas.getContext('2d');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const clouds = Array.from({ length: 22 }, () => ({
    lon: rnd() * 360 - 180,
    lat: (rnd() - 0.5) * 130,
    v: 0.0006 + rnd() * 0.0006, // degrees per millisecond
    puffs: Array.from({ length: 5 + ((rnd() * 4) | 0) }, (_, i) => ({ dx: (i - 3) * 2.2 + rnd() * 2, dy: (rnd() - 0.5) * 2.2, r: 1.8 + rnd() * 2.4 })),
  }));
  let dpr = 1, W = 0, H = 0, last = 0;

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
  }

  function draw(dt) {
    const { rot, scale, projection } = globe.state();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    /* fade as you zoom in, and stay faint while a country is open so they don't cover it */
    const alpha = clamp(1 - (scale - 1) / 2.2, 0, 1) * (globe.hasSelection() ? 0.3 : 0.7);
    const R = projection.scale(), toPx = (Math.PI / 180) * R;
    const centre = [-rot[0], -rot[1]];
    for (const c of clouds) {
      if (dt) { c.lon += c.v * dt; if (c.lon > 180) c.lon -= 360; }
      if (alpha < 0.01) continue;
      /* thin out towards the edge of the globe, where clouds would look squashed */
      const edge = clamp((Math.cos(angDist([c.lon, c.lat], centre)) - 0.12) / 0.4, 0, 1);
      if (edge <= 0) continue;
      const cosLat = Math.cos((c.lat * Math.PI) / 180);
      const layer = (ox, oy, k, fill, a) => {
        ctx.globalAlpha = alpha * a * edge; ctx.fillStyle = fill; ctx.beginPath();
        let any = false;
        for (const p of c.puffs) {
          const ll = [c.lon + (p.dx + ox) / Math.max(cosLat, 0.3), c.lat + p.dy + oy];
          const dist = angDist(ll, centre);
          if (dist > Math.PI / 2 - 0.05) continue;
          const xy = projection(ll);
          if (!xy) continue;
          const r = p.r * k * toPx * Math.max(0.35, Math.cos(dist)); // flatter towards the edge
          ctx.moveTo(xy[0] + r, xy[1]); ctx.arc(xy[0], xy[1], r, 0, Math.PI * 2); any = true;
        }
        if (any) ctx.fill();
      };
      layer(1.6, -1.6, 1, '#04263a', 0.45); // shadow, falling down-right
      layer(0, 0, 1, '#f3fbff', 1);
      layer(-0.6, 0.7, 0.55, '#ffffff', 0.8);
    }
    ctx.globalAlpha = 1;
  }

  function frame(t) {
    const dt = last ? Math.min(t - last, 50) : 0;
    last = t;
    draw(reduce ? 0 : dt);
    requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', resize);
  requestAnimationFrame(frame);
}
