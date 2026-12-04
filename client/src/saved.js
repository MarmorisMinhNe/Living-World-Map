/*
 * Favourite and recently viewed countries, kept in this browser only until accounts exist.
 * Storage can be missing or blocked (private windows), so every read and write is guarded.
 */
const KEY = 'wm:saved:v1';
const MAX_RECENT = 8;

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { fav: Array.isArray(v.fav) ? v.fav.filter((x) => typeof x === 'string') : [], recent: Array.isArray(v.recent) ? v.recent.filter((x) => typeof x === 'string') : [] };
  } catch { return { fav: [], recent: [] }; }
}
let data = read();
function write() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* keep it in memory only */ } }

export const saved = {
  favourites: () => data.fav.slice(),
  recent: () => data.recent.slice(),
  isFav: (iso3) => data.fav.includes(iso3),
  toggleFav(iso3) {
    data.fav = data.fav.includes(iso3) ? data.fav.filter((x) => x !== iso3) : [iso3, ...data.fav];
    write();
    return data.fav.includes(iso3);
  },
  addRecent(iso3) {
    data.recent = [iso3, ...data.recent.filter((x) => x !== iso3)].slice(0, MAX_RECENT);
    write();
  },
};
