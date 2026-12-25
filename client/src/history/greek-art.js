/*
 * Decorations for Greece's History panel, in the style of a black-figure vase: the head of Michelangelo's
 * David (a photo, cut out like Rome's Caesar bust), a black-and-orange Greek-key band, green laurels
 * (shared with Rome, see roman-art.js) and, on myth cards, a black medallion drawn here as SVG.
 */

/** Michelangelo's David, 1501–04 (Galleria dell'Accademia, Florence). A Renaissance statue in the spirit of Greek sculpture. */
export const davidHead = () => '<img class="bust photo" src="/history/art/david-head-v2.webp" alt="" width="300" height="413" decoding="async">';
export const DAVID_CREDIT = 'Header statue: Michelangelo, <i>David</i>, 1501–04, Galleria dell\'Accademia, Florence. It is a Renaissance work made in the spirit of ancient Greek sculpture, not an ancient one.';

/** A Cretan labyrinth in the square form of Knossos' coins, with the bull's head in the middle. */
function labyrinth() {
  let d = '';
  const rings = 5, step = 9, gap = 7;
  for (let i = 1; i <= rings; i++) {
    const r = i * step, side = i % 4;
    const sq = [[-r, -r], [r, -r], [r, r], [-r, r]];
    for (let s = 0; s < 4; s++) {
      const a = sq[s], b = sq[(s + 1) % 4];
      if (s !== side) { d += `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`; continue; }
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]);
      d += `M${a[0]} ${a[1]}L${mx - dx * gap} ${my - dy * gap}M${mx + dx * gap} ${my + dy * gap}L${b[0]} ${b[1]}`;
      if (i < rings) d += `M${mx + dx * gap} ${my + dy * gap}L${((mx + dx * gap) * (i - 1)) / i} ${((my + dy * gap) * (i - 1)) / i}`;
    }
  }
  return `<path d="${d}" fill="none" stroke="#e28a46" stroke-width="4.2" stroke-linecap="square"/>
    <path d="M-9 -3Q-15 -9 -12 -14Q-10 -8 -5 -6ZM9 -3Q15 -9 12 -14Q10 -8 5 -6Z" fill="#f1d488"/><ellipse cx="0" cy="1" rx="6" ry="7.5" fill="#f1d488"/>
    <circle cx="-2.4" cy="-.5" r="1" fill="#1a0c05"/><circle cx="2.4" cy="-.5" r="1" fill="#1a0c05"/>`;
}
const STAR = 'M0 -24L6.5 -7.5L24 -7.5L10 3L15.5 20L0 10L-15.5 20L-10 3L-24 -7.5L-6.5 -7.5Z';

/** The medallion at the top of a myth card. */
export const mythEmblem = (id) => `<svg class="emblem" viewBox="-58 -58 116 116" aria-hidden="true">
  <circle r="56" fill="#1a0c05"/><circle r="51" fill="none" stroke="#e28a46" stroke-width="1.5" stroke-dasharray="3 3"/>
  ${id === 'minotaur' ? labyrinth() : `<path d="${STAR}" fill="#f1d488" stroke="#7a5a12" stroke-width="1.5"/>`}</svg>`;
