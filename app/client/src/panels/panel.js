import { lineChart } from './charts.js';
import OUTLETS from '../data/news-outlets.json';
import { COMPARE, flagBand, fmtStat, globeFill, panelTheme, STATS, textOn } from '../lib/theme.js';
import { ago, esc, flagHTML, flagSrc, fmtBig, num } from '../lib/util.js';

export const WMO = { 0: ['Clear sky', 'sun'], 1: ['Mainly clear', 'sun'], 2: ['Partly cloudy', 'part'], 3: ['Overcast', 'cloud'], 45: ['Fog', 'fog'], 48: ['Freezing fog', 'fog'], 51: ['Light drizzle', 'rain'], 53: ['Drizzle', 'rain'], 55: ['Heavy drizzle', 'rain'], 56: ['Freezing drizzle', 'rain'], 57: ['Freezing drizzle', 'rain'], 61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'], 66: ['Freezing rain', 'rain'], 67: ['Freezing rain', 'rain'], 71: ['Light snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'snow'], 77: ['Snow grains', 'snow'], 80: ['Rain showers', 'rain'], 81: ['Rain showers', 'rain'], 82: ['Violent showers', 'rain'], 85: ['Snow showers', 'snow'], 86: ['Snow showers', 'snow'], 95: ['Thunderstorm', 'storm'], 96: ['Thunderstorm, hail', 'storm'], 99: ['Thunderstorm, hail', 'storm'] };

export function wxIcon(kind, day) {
  const sun = day ? '<circle cx="26" cy="24" r="10" fill="#ffd25c"/><g stroke="#ffd25c" stroke-width="3" stroke-linecap="round"><path d="M26 6v4M26 38v4M8 24h4M40 24h4M13 11l3 3M36 34l3 3M39 11l-3 3M16 34l-3 3"/></g>' : '<path d="M32 10a14 14 0 1 0 8 24a12 12 0 0 1-8-24z" fill="#e8e3c8"/>';
  const cloud = (x, y, c) => `<path d="M${x} ${y}h26a8 8 0 0 0 0-16a11 11 0 0 0-21-3a8 8 0 0 0-5 19z" fill="${c}"/>`;
  const shapes = {
    sun,
    part: sun + cloud(22, 48, '#e9f2f6'),
    cloud: cloud(14, 44, '#c6d6de') + cloud(24, 50, '#e9f2f6'),
    fog: cloud(18, 38, '#c6d6de') + '<g stroke="#9db9c7" stroke-width="3" stroke-linecap="round"><path d="M12 48h40M18 56h34"/></g>',
    rain: cloud(18, 44, '#c6d6de') + '<g stroke="#6cc4ff" stroke-width="3" stroke-linecap="round"><path d="M24 52l-3 6M34 52l-3 6M44 52l-3 6"/></g>',
    snow: cloud(18, 44, '#c6d6de') + '<g fill="#fff"><circle cx="24" cy="54" r="2.5"/><circle cx="34" cy="58" r="2.5"/><circle cx="44" cy="54" r="2.5"/></g>',
    storm: cloud(18, 44, '#9fb1bb') + '<path d="M34 46l-6 9h6l-4 8 10-12h-6l4-5z" fill="#ffd25c"/>',
  };
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${shapes[kind] || shapes.cloud}</svg>`;
}

const stat = (label, value, note) => `<div class="stat"><div class="k">${esc(label)}</div><div class="v">${esc(value)}</div><div class="y">${note ? esc(note) : '&nbsp;'}</div></div>`;
const retry = (what, msg) => `<p class="err">${esc(msg)}<button data-retry="${what}">Try again</button></p>`;
const SOURCES = `<div class="src">Sources: <a href="https://restcountries.com" target="_blank" rel="noopener">REST Countries</a>, <a href="https://data.worldbank.org" target="_blank" rel="noopener">World Bank</a> (latest year reported), <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>, <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">ExchangeRate-API</a>. Borders from Natural Earth.</div>`;

/** Local UTC offset in seconds from the weather reading, else from the main time zone. */
export function utcOffset(weather, profile) {
  const w = weather?.d;
  if (w && Number.isFinite(w.utcOffsetSec)) return [w.utcOffsetSec, ''];
  const tz = profile?.d?.country.timezones?.[0] || '';
  const m = /UTC([+-])(\d\d):(\d\d)/.exec(tz);
  if (m) return [(m[1] === '-' ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60), ' (main time zone)'];
  if (tz === 'UTC') return [0, ''];
  return [null, ''];
}
export const timeAt = (off) => new Date(Date.now() + off * 1000).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit', second: '2-digit' });

function flagFor(rec, c, name) {
  /* bundled flag first (works offline and on Windows), then REST Countries' copy, then emoji or code */
  const src = flagSrc(rec.iso2) || (c?.flagSvg && c.flagSvg.startsWith('https://') ? c.flagSvg : null);
  return src ? `<img src="${esc(src)}" alt="Flag of ${esc(name)}" data-c2="${esc(rec.iso2 || '')}" data-emoji="${esc(rec.flag || '')}">` : flagHTML(rec);
}
function bandHTML(iso3) {
  const stops = flagBand(iso3);
  return stops ? `<div class="band" style="background:linear-gradient(90deg,${stops})"></div>` : '<div class="band"></div>';
}
const THEME_VARS = ['--panel', '--panel-top', '--chip', '--line', '--mute', '--ink', '--accent', '--accent2', '--accent3'];

/** How a statistic changed over the chart's years, in words. */
function changeText(key, pts) {
  const [y0, v0] = pts[0], [, v1] = pts.at(-1);
  if (key === 'life') return `${v1 - v0 >= 0 ? '+' : ''}${num(v1 - v0, 1)} yrs since ${y0}`;
  if (key === 'urban') return `${v1 - v0 >= 0 ? '+' : ''}${num(v1 - v0, 0)} points since ${y0}`;
  if (key === 'infl') return `${fmtStat(key, v0)} in ${y0}`;
  if (!v0) return `since ${y0}`;
  const pct = ((v1 - v0) / Math.abs(v0)) * 100;
  return Math.abs(pct) >= 200 ? `${num(v1 / v0, 1)}× since ${y0}` : `${pct >= 0 ? '+' : ''}${num(pct, 0)}% since ${y0}`;
}

/**
 * The country panel, in two modes:
 *  show({ rec, profile, weather, history, starred })   one country
 *  showCompare({ a, b })                                two countries, each { rec, profile, weather, history }
 * Each part is { s: 'loading' | 'ok' | 'err', d, e }. Everything from the API is escaped before it is placed in HTML.
 */
export function createPanel(el, { onClose, onRetry, onPick, onStar, onCompare, onBack, onSwap, onTrueSize = () => {}, onQuiz = () => {}, onNeighbour = () => {}, recOf = () => null }) {
  let state = null, mode = 'one';
  let clockTimer = null;
  let trends = {}; // key -> { chart, series: [{ name, points, color }], key }
  let factsAll = false;

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'close') onClose();
    else if (b.dataset.retry) onRetry(b.dataset.retry);
    else if (b.dataset.c3) onPick(b.dataset.c3);
    else if (b.dataset.act === 'star') onStar();
    else if (b.dataset.act === 'compare') onCompare();
    else if (b.dataset.act === 'back') onBack();
    else if (b.dataset.act === 'swap') onSwap();
    else if (b.dataset.act === 'size') onTrueSize();
    else if (b.dataset.act === 'quiz') onQuiz();
    else if (b.dataset.act === 'facts') { factsAll = !factsAll; render(); }
  });

  /* Hovering (or tabbing to) a neighbour lights it up, here and on the globe. */
  let hoverNb = null;
  const nbOn = (b) => { const c3 = b?.dataset.c3 || null; if (c3 !== hoverNb) { hoverNb = c3; onNeighbour(c3); } };
  el.addEventListener('pointerover', (e) => nbOn(e.target.closest('.chips button')));
  el.addEventListener('focusin', (e) => nbOn(e.target.closest('.chips button')));
  el.addEventListener('focusout', () => nbOn(null));
  el.addEventListener('pointerleave', () => nbOn(null));

  function applyTheme(theme) {
    for (const v of THEME_VARS) el.style.removeProperty(v);
    if (theme) for (const [k, v] of Object.entries(theme)) el.style.setProperty(k, v);
  }

  /* Hover a trend chart to read any year. */
  function trendCaption(t, year) {
    if (t.series.length === 1) {
      const s = t.series[0];
      const p = year == null ? s.points.at(-1) : s.points.find((q) => q[0] === year);
      return p ? `<b>${esc(fmtStat(t.key, p[1]))}</b> <span>${p[0]}</span>` : `<span>No data for ${year}</span>`;
    }
    /* not hovering: each country's latest year, which can differ by a year or two */
    const y = year ?? Math.max(...t.series.map((s) => s.points.at(-1)[0]));
    return t.series.map((s) => {
      const p = year == null ? s.points.at(-1) : s.points.find((q) => q[0] === year);
      const late = p && p[0] !== y ? ` (${p[0]})` : '';
      return `<span class="who"><i style="background:${esc(s.color)}"></i>${esc(p ? fmtStat(t.key, p[1]) : '–')}${late}</span>`;
    }).join('') + `<span>${y}</span>`;
  }
  el.addEventListener('pointermove', (e) => {
    const box = e.target.closest('.trend');
    if (!box) return;
    const t = trends[box.dataset.k];
    const svg = box.querySelector('svg');
    if (!t || !svg) return;
    const r = svg.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const year = Math.round(t.chart.x0 + fx * (t.chart.x1 - t.chart.x0));
    const x = t.chart.sx(year).toFixed(1);
    const cross = svg.querySelector('.cross');
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
    box.querySelector('.tv').innerHTML = trendCaption(t, year);
  });
  el.addEventListener('pointerout', (e) => {
    const box = e.target.closest('.trend');
    if (!box || box.contains(e.relatedTarget)) return;
    const t = trends[box.dataset.k];
    box.querySelector('.cross')?.setAttribute('visibility', 'hidden');
    if (t) box.querySelector('.tv').innerHTML = trendCaption(t, null);
  });

  function trendsHTML(list, H) {
    trends = {};
    if (H.some((h) => h.s === 'loading')) return `<div class="trends">${'<div class="sk" style="height:120px"></div>'.repeat(4)}</div>`;
    if (H.some((h) => h.s === 'err')) return retry('history', 'The history could not be loaded.');
    const cards = STATS.map(({ key, label }) => {
      const series = list.map((x, i) => ({ name: x.name, color: x.color, points: H[i].d?.series?.[key]?.points || [] })).filter((s) => s.points.length >= 2);
      if (series.length < list.length) return '';
      const chart = lineChart(series);
      if (!chart) return '';
      trends[key] = { chart, series, key };
      const foot = series.length === 1 ? `<span>${chart.x0}</span><span>${esc(changeText(key, series[0].points))}</span>` : `<span>${chart.x0}</span><span>${chart.x1}</span>`;
      return `<div class="trend" data-k="${key}"><div class="tk">${esc(label)}</div><div class="tv">${trendCaption(trends[key], null)}</div>${chart.svg}<div class="tx">${foot}</div></div>`;
    }).join('');
    return cards ? `<div class="trends">${cards}</div>` : '<p class="note">No yearly history saved for this country yet.</p>';
  }

  function tickClock() {
    if (!state) return;
    const parts = mode === 'one' ? [['#clock', state]] : [['#clockA', state.a], ['#clockB', state.b]];
    for (const [id, s] of parts) {
      const c = el.querySelector(id);
      if (!c) continue;
      const [off, note] = utcOffset(s.weather, s.profile);
      c.textContent = off == null ? '–' : timeAt(off) + (mode === 'one' ? note : '');
    }
  }

  function weatherHTML(Wx) {
    if (Wx.s === 'err') return retry('weather', Wx.e || 'The weather could not be loaded.');
    if (Wx.s !== 'ok') return '<div class="sk" style="height:120px"></div>';
    const w = Wx.d;
    const [txt, kind] = WMO[w.weatherCode] || ['Unknown', 'cloud'];
    return `<div class="wx">${wxIcon(kind, w.isDay !== false)}<div><div class="t">${esc(num(w.temperatureC, 0))}°C</div><div class="c">${esc(txt)}</div></div>
      <div class="wxd"><div>Feels like<b>${esc(num(w.feelsLikeC, 0))}°C</b></div><div>Humidity<b>${esc(num(w.humidityPct, 0))}%</b></div><div>Wind<b>${esc(num(w.windKmh, 0))} km/h</b></div></div></div>
      ${w.stale ? `<p class="note" style="margin-top:10px">Weather service unreachable, showing the reading from ${esc(ago(w.fetchedAt))}.</p>` : ''}`;
  }

  function factsHTML(facts) {
    if (!facts?.length) return '';
    const shown = factsAll ? facts : facts.slice(0, 3);
    return `<div class="sec"><h3>Did you know?</h3><ul class="facts">${shown.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${facts.length > 3 ? `<button class="act sm" data-act="facts">${factsAll ? 'Fewer facts' : `${facts.length - 3} more ${facts.length - 3 === 1 ? 'fact' : 'facts'}`}</button>` : ''}</div>`;
  }

  function newsHTML(rec, name, N) {
    const outlets = (OUTLETS[rec.iso3] || []).filter(([, u]) => /^https:\/\//.test(u));
    let live;
    if (N.s === 'ok' && N.d.articles?.length) {
      live = `<ul class="news">${N.d.articles.slice(0, 6).map((a) => (/^https?:\/\//.test(a.url)
        ? `<li><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.title)}</a><small>${esc(a.domain)}${a.seenAt ? ` · ${esc(ago(a.seenAt))}` : ''}</small></li>` : '')).join('')}</ul>
        <p class="note" style="margin:6px 0 0">${N.d.scope === 'local' ? 'Latest stories from news sites in this country, in their own language.' : 'Latest English-language stories that mention this country.'}${N.d.stale ? ' Saved copy; the news service is not answering right now.' : ''}</p>`;
    } else if (N.s === 'ok') live = '<p class="note">No headlines in the last three days.</p>';
    else if (N.s === 'err') live = retry('news', `Live headlines are unavailable right now${N.e ? ` (${N.e})` : ''}.`);
    else live = '<div class="sk" style="height:96px"></div>';
    return `<div class="sec"><h3>News</h3>
      ${outlets.length ? `<div class="outlets">${outlets.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/></svg></a>`).join('')}</div>` : ''}
      ${live}
      <a class="more" href="https://news.google.com/search?q=${encodeURIComponent(name)}" target="_blank" rel="noopener">More about ${esc(name)} on Google News</a></div>`;
  }

  /* ---------- one country ---------- */
  function renderOne() {
    const { rec, profile: P, weather: Wx, history: Hx, starred, facts: didYouKnow, news: N = { s: 'loading' } } = state;
    const p = P.d;
    const c = p?.country;
    const name = c?.name || rec.name;
    const theme = rec.stub ? null : panelTheme(rec.iso3);
    applyTheme(theme);
    const accent = theme ? theme['--accent'] : '#ffd25c';

    let status;
    if (rec.stub) status = '<span class="dot"></span>No country profile for this area';
    else if (P.s === 'loading') status = '<span class="dot part"></span>Loading…';
    else if (P.s === 'err') status = `<span class="dot"></span>${esc(P.e)}<button data-retry="profile">Retry</button>`;
    else {
      const f = p.freshness;
      const stale = [f.facts.stale && 'facts', f.stats.stale && 'statistics', f.rates.stale && 'rates'].filter(Boolean);
      status = stale.length
        ? `<span class="dot part"></span>Saved data; ${esc(stale.join(', '))} not refreshed recently`
        : `<span class="dot live"></span>Statistics updated ${esc(ago(f.stats.updatedAt))}`;
    }

    let body = '';
    if (rec.stub) {
      body = `<div class="sec"><p class="note">${esc(name)} is drawn on the map but has no country profile, usually because it is disputed or a special territory.</p></div>`;
    } else if (P.s === 'loading') {
      body = `<div class="sec"><h3>Key figures</h3><div class="stats">${'<div class="sk"></div>'.repeat(6)}</div></div><div class="sec"><div class="sk" style="height:120px"></div></div>`;
    } else if (P.s === 'err') {
      body = `<div class="sec">${retry('profile', 'The country data could not be loaded.')}</div>`;
    } else {
      const s = p.stats;
      const pop = s.pop?.value ?? c.population;
      const statsHTML = Object.keys(s).length || c.population
        ? `<div class="stats">${STATS.map(({ key, label }) => {
          if (key === 'pop') return stat(label, pop ? fmtBig(pop) : 'No data', s.pop ? String(s.pop.year) : c.population ? 'REST Countries' : '');
          return stat(label, fmtStat(key, s[key]?.value), s[key] && String(s[key].year));
        }).join('')}</div>`
        : '<p class="note">No World Bank statistics saved for this country yet.</p>';

      const wxTitle = Wx.s === 'ok' && !Wx.d.atCapital ? 'Weather near the centre of the country' : `Weather in ${esc(c.capital || 'the capital')} now`;
      const fx = (p.currencies || []).map((cu) => {
        if (cu.code === 'USD') return `<div class="fxl"><span>${esc(cu.name)} (USD)</span><b>Base currency</b></div>`;
        if (cu.perUsd) {
          const r = cu.perUsd;
          return `<div class="fxl"><span>1 US dollar</span><b>${esc(num(r, r < 10 ? 3 : r < 1000 ? 2 : 0))} ${esc(cu.symbol || cu.code)}</b></div><div class="fxl"><span>${esc(cu.name)} (${esc(cu.code)})</span><span>1 ${esc(cu.code)} = $${esc(num(1 / r, 1 / r < 0.01 ? 5 : 3))}</span></div>`;
        }
        return `<div class="fxl"><span>${esc(cu.name)} (${esc(cu.code)})</span><span>No rate saved</span></div>`;
      }).join('');
      const rateDate = p.freshness.rates.asOf;
      const area = c.areaKm2;
      const facts = `<dl>
        <dt>Capital</dt><dd>${esc(c.capital || 'None')}</dd>
        <dt>Local time</dt><dd><span class="clock" id="clock">–</span></dd>
        <dt>Region</dt><dd>${esc([c.subregion, c.region].filter(Boolean).join(', '))}</dd>
        <dt>Area</dt><dd>${area ? `${esc(num(area))} km²` : '–'}</dd>
        ${pop && area ? `<dt>Density</dt><dd>${esc(num(pop / area, 0))} people per km²</dd>` : ''}
        <dt>Languages</dt><dd>${esc((c.languages || []).join(', ') || '–')}</dd>
        ${c.drivesOn ? `<dt>Drives on</dt><dd>the ${esc(c.drivesOn)}</dd>` : ''}
        ${c.callingCode ? `<dt>Calling code</dt><dd>${esc(c.callingCode)}</dd>` : ''}
        <dt>Status</dt><dd>${c.unMember ? 'UN member' : c.independent ? 'Independent, not a UN member' : 'Territory or partly recognised'}${c.landlocked ? ', landlocked' : ''}</dd>
      </dl>`;
      const nb = (p.neighbours || []).filter((n) => n.known);

      body = `<div class="sec"><h3>Key figures</h3>${statsHTML}</div>
        ${factsHTML(didYouKnow)}
        <div class="sec"><h3>Over time</h3>${trendsHTML([{ name, color: accent }], [Hx])}<p class="note" style="margin:8px 0 0">Hover a chart to read any year.</p></div>
        <div class="sec"><h3>${wxTitle}</h3>${weatherHTML(Wx)}</div>
        ${newsHTML(rec, name, N)}
        ${fx ? `<div class="sec"><h3>Money</h3><div class="fx">${fx}</div>${rateDate ? `<p class="note" style="margin-top:8px">Rates for ${esc(rateDate)}</p>` : ''}</div>` : ''}
        <div class="sec"><h3>At a glance</h3>${facts}</div>
        ${nb.length ? `<div class="sec"><h3>Neighbours</h3><div class="chips">${nb.map((n) => {
          const r = recOf(n.iso3) || { iso3: n.iso3 };
          const col = globeFill(n.iso3) || '#ffd25c';
          return `<button data-c3="${esc(n.iso3)}" style="--nc:${col};--nct:${textOn(col)}">${flagHTML(r)}<span>${esc(n.name)}</span></button>`;
        }).join('')}</div></div>` : ''}
        ${SOURCES}`;
    }

    const acts = rec.stub ? '' : `<div class="acts">
        <button class="act${starred ? ' on' : ''}" data-act="star" aria-pressed="${starred ? 'true' : 'false'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>${starred ? 'Favourite' : 'Add to favourites'}</button>
        <button class="act" data-act="compare"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h13l-3-3M20 17H7l3 3"/></svg>Compare</button>
        ${rec.feat ? '<button class="act" data-act="size"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9V5h4M19 9V5h-4M5 15v4h4M19 15v4h-4"/></svg>True size</button>' : ''}
        <button class="act" data-act="quiz"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6M12 17h.01"/></svg>Quiz: ${esc(rec.subregion || rec.region || 'region')}</button>
      </div>`;
    el.innerHTML = `<div class="ph">${rec.stub ? '<div class="band"></div>' : bandHTML(rec.iso3)}<button class="btn x" id="close" aria-label="Close">×</button>
      <div class="row"><div class="flagbox">${flagFor(rec, c, name)}</div><div style="padding-right:40px"><h2>${esc(name)}</h2><div class="off">${esc(c?.officialName && c.officialName !== name ? c.officialName : rec.region || '')}</div></div></div>
      ${acts}<div class="status">${status}</div></div>${body}`;
  }

  /* ---------- two countries side by side ---------- */
  function renderCompare() {
    const { a, b } = state;
    const side = [a, b];
    const names = side.map((x) => x.profile.d?.country.name || x.rec.name);
    applyTheme(null);
    const who = (x, i) => `<div class="who"><div class="flagbox sm">${flagFor(x.rec, x.profile.d?.country, names[i])}</div><div><i class="sw" style="background:${COMPARE[i]}"></i><b>${esc(names[i])}</b></div></div>`;
    const head = `<div class="ph cmp"><button class="btn x" id="close" aria-label="Close">×</button>
      <div class="pair">${who(a, 0)}<span class="vs">vs</span>${who(b, 1)}</div>
      <div class="acts"><button class="act" data-act="back">← Back to ${esc(names[0])}</button><button class="act" data-act="swap">Swap</button></div>
      <p class="note" style="margin:10px 0 0">Click another country, or search, to compare ${esc(names[0])} with it instead.</p></div>`;

    let body;
    if (side.some((x) => x.profile.s === 'loading')) {
      body = `<div class="sec"><div class="sk" style="height:220px"></div></div>`;
    } else if (side.some((x) => x.profile.s === 'err')) {
      body = `<div class="sec">${retry('profile', 'The country data could not be loaded.')}</div>`;
    } else {
      const P = side.map((x) => x.profile.d);
      const val = (key, i) => (key === 'pop' ? P[i].stats.pop?.value ?? P[i].country.population : P[i].stats[key]?.value);
      const rows = [
        ...STATS.map(({ key, label }) => ({ label, v: [val(key, 0), val(key, 1)], f: (v) => fmtStat(key, v), years: [P[0].stats[key]?.year, P[1].stats[key]?.year] })),
        { label: 'Area', v: P.map((p) => p.country.areaKm2), f: (v) => (v ? `${num(v)} km²` : 'No data') },
        { label: 'People per km²', v: P.map((p, i) => (val('pop', i) && p.country.areaKm2 ? val('pop', i) / p.country.areaKm2 : null)), f: (v) => (v == null ? 'No data' : num(v, 0)) },
      ];
      const rowHTML = (r) => {
        const max = Math.max(...r.v.map((v) => (Number.isFinite(v) ? Math.abs(v) : 0)));
        const cell = (v, i) => `<div class="cv"><span>${esc(r.f(v))}</span><i style="width:${max && Number.isFinite(v) ? Math.max(2, (Math.abs(v) / max) * 100).toFixed(1) : 0}%;background:${COMPARE[i]}"></i></div>`;
        return `<div class="crow"><div class="cl">${esc(r.label)}</div>${cell(r.v[0], 0)}${cell(r.v[1], 1)}</div>`;
      };
      const wx = (x) => (x.weather.s === 'ok' ? `${num(x.weather.d.temperatureC, 0)}°C, ${(WMO[x.weather.d.weatherCode] || ['Unknown'])[0]}` : x.weather.s === 'err' ? 'Unavailable' : '…');
      const money = (p) => (p.currencies || []).map((cu) => (cu.code === 'USD' ? 'US dollar' : cu.perUsd ? `1 USD = ${num(cu.perUsd, cu.perUsd < 10 ? 3 : cu.perUsd < 1000 ? 2 : 0)} ${cu.code}` : cu.code)).join(', ') || '–';
      const two = (label, f) => `<div class="crow txt"><div class="cl">${esc(label)}</div><div class="cv">${f(0)}</div><div class="cv">${f(1)}</div></div>`;
      body = `<div class="sec"><h3>Key figures</h3><div class="ckey"><span><i style="background:${COMPARE[0]}"></i>${esc(names[0])}</span><span><i style="background:${COMPARE[1]}"></i>${esc(names[1])}</span></div>${rows.map(rowHTML).join('')}<p class="note" style="margin:8px 0 0">Bars compare the two countries; the longer bar is the larger number.</p></div>
        <div class="sec"><h3>Over time</h3><div class="ckey"><span><i style="background:${COMPARE[0]}"></i>${esc(names[0])}</span><span><i style="background:${COMPARE[1]}"></i>${esc(names[1])}</span></div>${trendsHTML(side.map((x, i) => ({ name: names[i], color: COMPARE[i] })), side.map((x) => x.history))}</div>
        <div class="sec"><h3>Right now</h3>
          ${two('Weather in the capital', (i) => esc(wx(side[i])))}
          ${two('Local time', (i) => `<span class="clock" id="clock${'AB'[i]}">–</span>`)}
          ${two('Money', (i) => esc(money(P[i])))}
        </div>
        <div class="sec"><h3>At a glance</h3>
          ${two('Capital', (i) => esc(P[i].country.capital || 'None'))}
          ${two('Region', (i) => esc(P[i].country.subregion || P[i].country.region || '–'))}
          ${two('Languages', (i) => esc((P[i].country.languages || []).join(', ') || '–'))}
          ${two('Drives on', (i) => esc(P[i].country.drivesOn ? `the ${P[i].country.drivesOn}` : '–'))}
          ${two('Coast', (i) => (P[i].country.landlocked ? 'Landlocked' : 'Has a coast'))}
          ${two('Neighbours', (i) => String((P[i].neighbours || []).filter((n) => n.known).length))}
        </div>${SOURCES}`;
    }
    el.innerHTML = head + body;
  }

  function render() {
    if (!state) return;
    if (mode === 'one') renderOne(); else renderCompare();
    tickClock();
  }

  function open(next, nextMode) {
    if (state?.rec && next.rec !== state.rec) factsAll = false;
    const key = (s, m) => (m === 'one' ? s.rec.iso3 : `${s.a.rec.iso3}-${s.b.rec.iso3}`);
    const fresh = !state || mode !== nextMode || key(state, mode) !== key(next, nextMode);
    state = next; mode = nextMode;
    el.hidden = false;
    if (fresh) el.scrollTop = 0;
    render();
    clearInterval(clockTimer);
    clockTimer = setInterval(tickClock, 1000);
  }

  return {
    show(next) { open(next, 'one'); },
    showCompare(next) { open(next, 'two'); },
    hide() { state = null; el.hidden = true; clearInterval(clockTimer); nbOn(null); },
    get open() { return !el.hidden; },
  };
}
