import { timeAt, utcOffset, WMO, wxIcon } from './panel.js';
import { panelTheme } from '../lib/theme.js';
import { ago, esc, fmtBig, num } from '../lib/util.js';

/*
 * The capital city card: opens from the star badge on the globe, next to the country panel.
 * Wikipedia gives the photo and summary, Wikidata the population, area, elevation and founding year.
 * Sunrise, sunset, local time and the nearest capitals are worked out here, so the card is useful
 * even when Wikipedia can't be reached.
 */
const RAD = Math.PI / 180;
function kmBetween(a, b) {
  const dφ = (b[0] - a[0]) * RAD, dλ = (b[1] - a[1]) * RAD;
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dλ / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Today's sunrise and sunset in minutes after midnight UTC (NOAA's simple formula), or polar day / night. */
export function sunTimes([lat, lon], date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((date - start) / 864e5);
  const g = (2 * Math.PI / 365) * (day - 1);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = (Math.cos(90.833 * RAD) - Math.sin(lat * RAD) * Math.sin(decl)) / (Math.cos(lat * RAD) * Math.cos(decl));
  if (cosH > 1) return { polar: 'night' };
  if (cosH < -1) return { polar: 'day' };
  const ha = Math.acos(cosH) / RAD;
  const noon = 720 - 4 * lon - eot;
  return { rise: noon - 4 * ha, set: noon + 4 * ha, dayMin: 8 * ha };
}
const clock = (minUtc, off) => {
  const m = (((minUtc + off / 60) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = Math.round(m % 60);
  const d = new Date(Date.UTC(2000, 0, 1, h, mm === 60 ? 59 : mm));
  return d.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
};
const latLonText = ([lat, lon]) => `${num(Math.abs(lat), 2)}°${lat >= 0 ? 'N' : 'S'}, ${num(Math.abs(lon), 2)}°${lon >= 0 ? 'E' : 'W'}`;

export function createCapitalCard(el, { onClose, onRetry, onPick }) {
  let state = null;
  let tick = null;

  function nearest(rec, ll, all) {
    return all.filter((c) => c !== rec && c.capitalLL && c.capital && !c.stub)
      .map((c) => ({ c, km: kmBetween(ll, c.capitalLL) }))
      .sort((a, b) => a.km - b.km).slice(0, 4);
  }

  function render() {
    if (!state) return;
    const { rec, cap: C, weather: Wx, profile, countries } = state;
    const d = C.s === 'ok' ? C.d : null;
    const info = d?.info || null;
    const name = d?.name || rec.capital || 'Capital';
    const ll = d?.latLon || rec.capitalLL || null;
    const theme = panelTheme(rec.iso3);
    for (const [k, v] of Object.entries(theme || {})) el.style.setProperty(k, v);

    const [off] = utcOffset(Wx?.s === 'ok' && Wx.d.atCapital ? Wx : null, profile);
    const sun = ll ? sunTimes(ll) : null;
    const tiles = [];
    const tile = (k, v, y = '') => tiles.push(`<div class="stat"><div class="k">${esc(k)}</div><div class="v">${v}</div><div class="y">${y ? esc(y) : '&nbsp;'}</div></div>`);
    if (off != null) tile('Local time', `<span data-clock="${off}">${esc(timeAt(off))}</span>`, (() => { const h = off / 3600; return `UTC${h >= 0 ? '+' : '−'}${num(Math.abs(h), Number.isInteger(h) ? 0 : 1)}`; })());
    if (sun && off != null) {
      if (sun.polar) tile('Sunlight', sun.polar === 'day' ? 'Sun all day' : 'No sunrise', 'Polar ' + sun.polar);
      else {
        tile('Sunrise', esc(clock(sun.rise, off)), `${Math.floor(sun.dayMin / 60)} h ${Math.round(sun.dayMin % 60)} min of daylight`);
        tile('Sunset', esc(clock(sun.set, off)), 'today');
      }
    }
    if (info?.population) tile('City population', esc(fmtBig(info.population)), info.populationYear ? String(info.populationYear) : 'Wikidata');
    if (info?.areaKm2) tile('City area', `${esc(num(info.areaKm2, info.areaKm2 < 100 ? 1 : 0))} km²`, info.population ? `${num(info.population / info.areaKm2)} people per km²` : '');
    if (info?.elevationM != null) tile('Height above sea', `${esc(num(info.elevationM))} m`);
    if (info?.founded) tile('Founded', esc(info.founded), (() => { const y = parseInt(info.founded, 10); return /BC/.test(info.founded) ? `${num(new Date().getFullYear() + y)} years ago` : Number.isFinite(y) ? `${num(new Date().getFullYear() - y)} years ago` : ''; })());

    let wx = '';
    if (Wx?.s === 'ok' && Wx.d.atCapital) {
      const w = Wx.d, [txt, kind] = WMO[w.weatherCode] || ['Unknown', 'cloud'];
      wx = `<div class="sec"><h3>Weather now</h3><div class="wx">${wxIcon(kind, w.isDay !== false)}<div><div class="t">${esc(num(w.temperatureC, 0))}°C</div><div class="c">${esc(txt)} · feels like ${esc(num(w.feelsLikeC, 0))}°C</div></div></div></div>`;
    }

    let about;
    if (C.s === 'loading') about = '<div class="sk" style="height:110px"></div>';
    else if (info?.extract) {
      const text = info.extract.length > 700 ? `${info.extract.slice(0, 700).replace(/\s+\S*$/, '')}…` : info.extract;
      about = `<p class="about">${esc(text)}</p>${info.url ? `<a class="more" href="${esc(info.url)}" target="_blank" rel="noopener">Read more on Wikipedia</a>` : ''}`;
    } else {
      const why = C.s === 'err' ? C.e : d?.error;
      about = `<p class="err">Wikipedia could not be reached${why ? ` (${esc(why)})` : ''}, so there is no description yet.<button data-retry="capital">Try again</button></p>`;
    }
    if (d?.stale) about += `<p class="note" style="margin-top:8px">Saved copy from ${esc(ago(d.fetchedAt))}; Wikipedia is not answering right now.</p>`;

    const near = ll ? nearest(rec, ll, countries) : [];
    const img = info?.image?.url;
    el.innerHTML = `
      <div class="ch${img ? ' photo' : ''}">
        ${img ? `<img src="${esc(img)}" alt="${esc(name)}" referrerpolicy="no-referrer">` : '<div class="star" aria-hidden="true">★</div>'}
        <div class="ct"><div class="kicker">★ Capital of ${esc(rec.name)}</div><h2>${esc(name)}</h2>${info?.description ? `<div class="desc">${esc(info.description)}</div>` : ''}</div>
        <button class="x" data-act="close" aria-label="Close the capital panel">×</button>
      </div>
      ${tiles.length ? `<div class="sec"><div class="stats">${tiles.join('')}</div>${ll ? `<p class="note" style="margin:10px 0 0">Position ${esc(latLonText(ll))}</p>` : ''}</div>` : ''}
      ${wx}
      <div class="sec"><h3>About ${esc(name)}</h3>${about}</div>
      ${near.length ? `<div class="sec"><h3>Nearest capitals</h3><div class="near">${near.map(({ c, km }) => `<button data-pick="${esc(c.iso3)}"><b>${esc(c.capital)}</b><span>${esc(c.name)} · ${esc(num(km < 100 ? Math.round(km) : Math.round(km / 10) * 10))} km</span></button>`).join('')}</div></div>` : ''}
      <div class="src">Sources: <a href="https://www.wikipedia.org" target="_blank" rel="noopener">Wikipedia</a> and <a href="https://www.wikidata.org" target="_blank" rel="noopener">Wikidata</a> (CC BY-SA, CC0), <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>. Sunrise and sunset are calculated.</div>`;
    el.hidden = false;
    const im = el.querySelector('.ch img');
    if (im) im.onerror = () => { im.closest('.ch').classList.remove('photo'); im.replaceWith(Object.assign(document.createElement('div'), { className: 'star', textContent: '★' })); };
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'close') onClose();
    else if (b.dataset.retry) onRetry();
    else if (b.dataset.pick) onPick(b.dataset.pick);
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } });

  return {
    show(s) {
      const fresh = !state || state.rec !== s.rec;
      state = s;
      render();
      if (fresh) { el.scrollTop = 0; el.querySelector('.x')?.focus({ preventScroll: true }); }
      clearInterval(tick);
      tick = setInterval(() => el.querySelectorAll('[data-clock]').forEach((c) => { c.textContent = timeAt(+c.dataset.clock); }), 1000);
    },
    hide() { state = null; clearInterval(tick); el.hidden = true; el.innerHTML = ''; },
    get open() { return !!state; },
    get rec() { return state?.rec || null; },
  };
}
