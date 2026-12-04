export const $ = (s) => document.querySelector(s);

/** Escape text before it joins an HTML string. Every value from the API goes through this. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const hash = (s) => {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967295;
};

export function fmtBig(n) {
  if (n == null || !Number.isFinite(n)) return '–';
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)} trillion`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)} billion`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  return Math.round(n).toLocaleString('en-US');
}

export const num = (n, d = 0) => (n == null || !Number.isFinite(n) ? '–' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));

/** "3 hours ago" style age for freshness labels. */
export function ago(isoStr) {
  if (!isoStr) return 'never';
  const s = (Date.now() - new Date(isoStr).getTime()) / 1000;
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 129600) return `${Math.round(s / 3600)} hours ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/* Windows does not draw flag emoji; show the 2-letter code there instead. */
export const emojiOK = (() => {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 20;
    const x = c.getContext('2d');
    x.font = '16px sans-serif';
    x.fillText('\u{1F1FB}\u{1F1F3}', 0, 16);
    const d = x.getImageData(0, 0, 20, 20).data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (Math.abs(d[i] - d[i + 1]) > 30 || Math.abs(d[i + 1] - d[i + 2]) > 30)) return true;
    return false;
  } catch { return false; }
})();

/** Path of the bundled flag image (client/public/flags, from flag-icons, MIT), or null. */
export const flagSrc = (iso2) => (/^[A-Za-z]{2}$/.test(iso2 || '') ? `/flags/${iso2.toLowerCase()}.svg` : null);
/** Small flag: the bundled image; if it fails to load, main.js swaps in the emoji or the 2-letter code. */
export const flagHTML = (c) => {
  const src = flagSrc(c && c.iso2);
  if (src) return `<img class="fl img" src="${src}" alt="" data-c2="${esc(c.iso2)}" data-emoji="${esc(c.flag || '')}">`;
  return flagFallback(c);
};
export const flagFallback = (c) => (c && c.flag && emojiOK ? `<span class="fl">${esc(c.flag)}</span>` : `<span class="fl code">${esc((c && c.iso2) || '··')}</span>`);
/** Angle in radians between two [lon, lat] points in degrees. Same as d3.geoDistance, but several times
 *  faster (d3's goes through its general geometry stream), which matters in code that runs every frame. */
export function angDist(a, b) {
  const R = Math.PI / 180;
  const s1 = Math.sin(((b[1] - a[1]) * R) / 2), s2 = Math.sin(((b[0] - a[0]) * R) / 2);
  const h = s1 * s1 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * s2 * s2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
