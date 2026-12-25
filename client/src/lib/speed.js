/*
 * How fast the play buttons run: one choice for the whole site, remembered in this browser.
 * The time slider for statistics (main.js) and History mode (history/history.js) both use it.
 */
const KEY = 'wm:speed';
export const SPEEDS = [0.25, 0.5, 1, 2, 4];
const listeners = new Set();
let speed = 1;
try { const s = +localStorage.getItem(KEY); if (SPEEDS.includes(s)) speed = s; } catch { /* storage blocked */ }

export const getSpeed = () => speed;
export function setSpeed(s) {
  if (!SPEEDS.includes(s) || s === speed) return;
  speed = s;
  try { localStorage.setItem(KEY, String(s)); } catch { /* storage blocked */ }
  for (const fn of listeners) fn(s);
}
export const onSpeed = (fn) => { listeners.add(fn); };
/** The menu itself. Mark it with data-speed so every copy on the page can be kept in step. */
export const speedMenu = () => `<select class="speed" data-speed aria-label="Play speed" title="Play speed">${SPEEDS.map((s) => `<option value="${s}"${s === speed ? ' selected' : ''}>${s}×</option>`).join('')}</select>`;

if (typeof document !== 'undefined') {
  document.addEventListener('change', (e) => { if (e.target.matches?.('select[data-speed]')) setSpeed(+e.target.value); });
  onSpeed((s) => { for (const el of document.querySelectorAll('select[data-speed]')) el.value = String(s); });
}
