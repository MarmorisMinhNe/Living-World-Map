/*
 * Decorations for Rome's History panel: Caesar's marble bust (a public-domain museum photo),
 * green laurel branches and a Greek-key band (both drawn here as SVG).
 */

/** Leaves along a curve: n pairs from t=0 to 1 on a quadratic curve p0 -> c -> p1. */
function leaves(p0, c, p1, n, size, fill, veined = false) {
  const at = (t) => [(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t * t * p1[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t * t * p1[1]];
  let out = `<path d="M${p0[0]} ${p0[1]} Q${c[0]} ${c[1]} ${p1[0]} ${p1[1]}" fill="none" stroke="${veined ? '#5b4a1e' : fill}" stroke-width="${size * 0.14}" stroke-linecap="round"/>`;
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 0.6);
    const [x, y] = at(t), [x2, y2] = at(Math.min(1, t + 0.01));
    const ang = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI;
    const s = size * (1 - t * 0.35);
    for (const side of [-1, 1]) {
      const tr = `rotate(${(ang + side * 38).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)}) translate(${(s * 0.75).toFixed(1)} 0)`;
      out += `<g transform="${tr}"><ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(s * 0.95).toFixed(1)}" ry="${(s * 0.36).toFixed(1)}" fill="${fill}"${veined ? ` stroke="#1f4019" stroke-width="${(s * 0.05).toFixed(2)}"` : ''}/>`
        + (veined ? `<path d="M${(x - s * 0.8).toFixed(1)} ${y.toFixed(1)}H${(x + s * 0.8).toFixed(1)}" stroke="#b9dd8a" stroke-opacity=".7" stroke-width="${(s * 0.07).toFixed(2)}"/>` : '') + '</g>';
    }
  }
  return out;
}

const leafGrad = (id) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc163"/><stop offset=".55" stop-color="#4c8a3a"/><stop offset="1" stop-color="#2b5a26"/></linearGradient>`;

/** A green laurel branch, tied with a red ribbon, for each side of the year. */
export const laurelBranch = (flip = false) => `<svg class="laurel${flip ? ' flip' : ''}" viewBox="0 0 60 120" aria-hidden="true">
  <defs>${leafGrad(flip ? 'glb' : 'gla')}</defs>
  ${leaves([44, 116], [4, 70], [40, 6], 9, 9, `url(#${flip ? 'glb' : 'gla'})`, true)}
  <circle cx="44" cy="116" r="3" fill="#c9302c" stroke="#5a0d10"/></svg>`;

/** Julius Caesar: a marble bust by Andrea Ferrucci, about 1512–14, in the Metropolitan Museum of Art, New York.
    The Met marks the photo Public Domain (Open Access), free to use; we cut out its grey background. */
export const caesarBust = () => '<img class="bust photo" src="/history/art/caesar-bust.webp" alt="" width="300" height="353" decoding="async">';
export const BUST_CREDIT = 'Caesar bust: Andrea Ferrucci, <i>Julius Caesar</i>, about 1512–14, <a href="https://www.metmuseum.org/art/collection/search/192717" target="_blank" rel="noopener">The Metropolitan Museum of Art</a> (public domain).';

/** A Greek-key (meander) strip, used as the gold band under the header. */
export const meander = () => '<div class="meander" aria-hidden="true"></div>';
