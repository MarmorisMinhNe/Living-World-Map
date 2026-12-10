/*
 * Measures each flag's main colours by how much of the flag they cover, and writes
 * client/src/data/flag-palette.json: { ISO3: [[hex, share], ...] }, biggest first, up to 4 colours.
 * Run once after changing the flags in client/public/flags/: node scripts/build-flag-palette.cjs
 * Needs Playwright with Chromium (only for this build step; the site does not use it).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const countries = require(path.join(root, 'data/countries-fallback.json'));

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<canvas id="c" width="120" height="90"></canvas>');
  const out = {};
  for (const c of countries) {
    if (!c.c2) continue;
    const file = path.join(root, 'client/public/flags', `${c.c2.toLowerCase()}.svg`);
    if (!fs.existsSync(file)) continue;
    const dataUrl = `data:image/svg+xml;base64,${fs.readFileSync(file).toString('base64')}`;
    out[c.c3] = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const cv = document.getElementById('c');
      const x = cv.getContext('2d');
      x.clearRect(0, 0, 120, 90);
      x.drawImage(img, 0, 0, 120, 90);
      const d = x.getImageData(0, 0, 120, 90).data;
      /* bucket similar colours, then merge buckets that are close */
      const buckets = new Map();
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
        const b = buckets.get(k) || { n: 0, r: 0, g: 0, b: 0 };
        b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
        buckets.set(k, b);
      }
      const list = [...buckets.values()].map((b) => ({ n: b.n, c: [b.r / b.n, b.g / b.n, b.b / b.n] })).sort((a, b) => b.n - a.n);
      const merged = [];
      for (const b of list) {
        const near = merged.find((m) => Math.hypot(m.c[0] - b.c[0], m.c[1] - b.c[1], m.c[2] - b.c[2]) < 60);
        if (near) { const t = near.n + b.n; near.c = near.c.map((v, j) => (v * near.n + b.c[j] * b.n) / t); near.n = t; } else merged.push({ ...b });
      }
      const total = merged.reduce((s, m) => s + m.n, 0);
      const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
      return merged.sort((a, b) => b.n - a.n).filter((m) => m.n / total > 0.03).slice(0, 4).map((m) => [hex(m.c), +(m.n / total).toFixed(3)]);
    }, dataUrl);
  }
  fs.writeFileSync(path.join(root, 'client/src/data/flag-palette.json'), JSON.stringify(out));
  console.log(`Measured ${Object.keys(out).length} flags.`);
  await browser.close();
})();
