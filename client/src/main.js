import './styles/index.css';
import { api } from './lib/api.js';
import { startClouds } from './globe/clouds.js';
import { createGlobe } from './globe/globe.js';
import { startDecor } from './globe/decor.js';
import { funFacts } from './panels/facts.js';
import { createCapitalCard } from './panels/capital.js';
import { createPanel } from './panels/panel.js';
import { HL_MODES, loadFlag, loadNature, loadWater, waterFor } from './globe/highlight.js';
import { fmtLatLon, parseCoords, PLACE_KINDS, PLACES } from './data/places.js';
import { createQuiz } from './panels/quiz.js';
import { saved } from './lib/saved.js';
import SHAPE_REGIONS from './data/shape-regions.json';
import { colorForValue, globeFill, COMPARE, legendFor, MEASURES, NO_DATA, REGIONS, regionColor } from './lib/theme.js';
import { $, clamp, esc, flagFallback, flagHTML, fmtBig, num } from './lib/util.js';
import { getSpeed, onSpeed, speedMenu } from './lib/speed.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- state ---------- */
let countries = [];            // from /api/countries
const byIso3 = new Map();
let globe = null;
let history = null;             // History mode (empires through time), made once the globe exists
const featByKey = new Map();    // globe shape key (ISO number, else name) -> shape, for History's Then and now
let decor = null;
let cur = null;                // the open country
let comparing = null;          // { a: rec, b: rec | null } while comparing; b is null while picking
let measure = 'region';        // what colours the globe
const profiles = new Map();    // iso3 -> { s, d, e }
const weathers = new Map();
const histories = new Map();
const newsBy = new Map();
const placeRecs = PLACES.map((P) => ({ ...P, color: PLACE_KINDS[P.kind].color, glyph: PLACE_KINDS[P.kind].glyph }));
let curPlace = null;            // the open place of interest
const capitals = new Map();     // iso3 -> { s, d, e } for the capital city card
const panelEl = $('#panel');
const LOADING = { s: 'loading' };

const capCard = createCapitalCard($('#capital'), {
  onClose: () => closeCapital(),
  onRetry: () => { if (capCard.rec) loadCapital(capCard.rec, true); },
  onPick: (iso3) => { const r = byIso3.get(iso3); if (r) { select(r); openCapital(r); } },
});
const panel = createPanel(panelEl, {
  onClose: () => closePanel(),
  onRetry: (what) => {
    for (const rec of shown()) {
      if (what === 'weather') loadWeather(rec, true);
      else if (what === 'history') loadHistory(rec, true);
      else if (what === 'news') loadNews(rec, true);
      else loadProfile(rec, true);
    }
  },
  onPick: (iso3) => { const r = byIso3.get(iso3); if (r) select(r); },
  onStar: () => { if (cur && !cur.stub) { saved.toggleFav(cur.iso3); render(); } },
  onCompare: () => startCompare(),
  onBack: () => { const a = comparing?.a; endCompare(); if (a) select(a); },
  recOf: (iso3) => byIso3.get(iso3),
  onTrueSize: () => startTrueSize(),
  onQuiz: () => { if (cur) quiz.start(cur.subregion ? { label: cur.subregion, filter: (r) => r.subregion === cur.subregion } : { label: cur.region, filter: (r) => r.region === cur.region }); },
  /* hovering a neighbour lights it up on the globe in its own flag colour */
  onNeighbour: (iso3) => { const r = iso3 && byIso3.get(iso3); globe?.glow(r?.feat || null, r ? globeFill(r.iso3) || '#ffd25c' : null); },
  onSwap: () => { if (comparing?.b) { comparing = { a: comparing.b, b: comparing.a }; cur = comparing.a; showPair(); } },
});

/* A flag image that fails to load becomes the emoji, or the 2-letter code where emoji flags don't draw (Windows). */
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img instanceof HTMLImageElement && img.dataset.c2 !== undefined) img.outerHTML = flagFallback({ iso2: img.dataset.c2, flag: img.dataset.emoji });
}, true);

/** The countries the panel currently shows. */
const shown = () => (comparing?.b ? [comparing.a, comparing.b] : cur ? [cur] : []);
document.body.classList.toggle('reduce', reduce);

/* The part of the screen the globe should use: left of the panel on desktop, above the sheet on phones. */
function viewArea() {
  const W = innerWidth, H = innerHeight;
  if (history?.active) return W > 760 ? { x: 0, y: 0, w: W - 430, h: H - 96 } : { x: 0, y: 60, w: W, h: Math.max(160, H - Math.min(H * 0.46, 520) - 150) };
  if (curPlace && W > 760) return { x: 0, y: 0, w: W - 430, h: H };
  if (panel.open && W > 760) return { x: 0, y: 0, w: W - 430 - (capCard.open && W > 1100 ? 364 : 0), h: H };
  if (panel.open) { const ph = panelEl.getBoundingClientRect().height || H * 0.58; return { x: 0, y: 110, w: W, h: Math.max(160, H - ph - 110) }; }
  return { x: 0, y: W <= 760 ? 60 : 0, w: W, h: H - (W <= 760 ? 60 : 0) };
}

/* ---------- tooltip (follows the pointer, since the globe turns under it) ---------- */
const tip = $('#tip');
function showTip(f, xy) {
  if (!f || quiz.active || globe?.ghost) { tip.hidden = true; return; }
  const r = f.rec;
  const pop = r.population ? `${fmtBig(r.population)} people` : '';
  const m = MEASURES[measure];
  const sv = m.key && statAt(r);
  const statLine = m.key ? `<div class="m">${esc(m.label)}: <b>${sv ? `${esc(m.fmt(sv[0]))}</b> (${esc(sv[1])})` : 'no data</b>'}</div>` : '';
  const action = comparing && !r.stub && r !== comparing.a ? `Click to compare with ${esc(comparing.a.name)}` : 'Click to zoom in and see live data';
  tip.innerHTML = `<div class="row">${flagHTML(r)}<div><b>${esc(r.name)}</b></div>${saved.isFav(r.iso3) ? '<span class="fav" aria-label="Favourite">★</span>' : ''}</div>`
    + (r.stub
      ? `<div class="s">${countries.length ? 'Disputed or special area, no country profile' : 'Country data unavailable right now'}</div>`
      : `<div class="s">${r.capital ? `Capital ${esc(r.capital)}, ` : ''}${esc(r.subregion || r.region || '')}${pop ? `<br>${esc(pop)}` : ''}</div>${statLine}<div class="go">${action}</div>`);
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${clamp(xy[0], w / 2 + 8, innerWidth - w / 2 - 8)}px`;
  tip.style.top = `${clamp(xy[1] - 10, h + 20, innerHeight - 8)}px`;
}

function showPlaceTip(P, xy) {
  if (quiz.active) { tip.hidden = true; return; }
  tip.innerHTML = `<div class="row"><span class="pdot" style="background:${P.color}" aria-hidden="true">${esc(P.glyph)}</span><div><b>${esc(P.name)}</b></div></div><div class="s">${esc(PLACE_KINDS[P.kind].one)} · ${esc(P.where)}</div><div class="go">${P === curPlace ? 'Its card is open' : 'Click for the story'}</div>`;
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${clamp(xy[0], w / 2 + 8, innerWidth - w / 2 - 8)}px`;
  tip.style.top = `${clamp(xy[1] - 14, h + 20, innerHeight - 8)}px`;
}
function showPinTip(name, xy) {
  if (!cur || quiz.active) { tip.hidden = true; return; }
  tip.innerHTML = `<div class="row"><span class="capstar" aria-hidden="true">★</span><div><b>${esc(name)}</b></div></div><div class="s">Capital of ${esc(cur.name)}</div><div class="go">${capCard.open ? 'The city panel is open' : 'Click to see the city'}</div>`;
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${clamp(xy[0], w / 2 + 8, innerWidth - w / 2 - 8)}px`;
  tip.style.top = `${clamp(xy[1] - 14, h + 20, innerHeight - 8)}px`;
}

/** Link each globe shape to its country record, by ISO numeric code, else by name (Kosovo has no code). */
function attachRecords() {
  if (!globe) return;
  byIso3.clear();
  const byCcn3 = new Map(), byName = new Map();
  for (const c of countries) { byIso3.set(c.iso3, c); if (c.ccn3) byCcn3.set(c.ccn3, c); byName.set(c.name.toLowerCase(), c); }
  featByKey.clear();
  for (const f of globe.features) {
    featByKey.set(f.id || f.properties.name, f);
    let rec = (f.id && byCcn3.get(f.id)) || byName.get(f.properties.name.toLowerCase());
    if (!rec) {
      rec = { iso3: `X${f.properties.name.replace(/\W/g, '').slice(0, 8).toUpperCase()}`, name: f.properties.name, stub: true };
      byIso3.set(rec.iso3, rec);
    }
    f.rec = rec;
    /* a few small territories share their country's number (Ashmore and Cartier Islands with Australia):
       the country's own, larger shape is the one to zoom to */
    if (!rec.feat || rec.feat.area < f.area) rec.feat = f;
  }
  paintGlobe();
  decor?.refresh();
}

/* ---------- colour the globe by a statistic ---------- */
const colorBy = $('#colorBy'), legend = $('#legend');
colorBy.innerHTML = Object.entries(MEASURES).map(([k, m]) => `<option value="${k}">${esc(m.label)}</option>`).join('');
function paintGlobe() {
  if (globe) globe.setFills((f) => (measure === 'region' ? (f.rec?.stub ? NO_DATA : regionColor(f.rec?.region, f.id || f.properties.name)) : colorForValue(measure, statAt(f.rec)?.[0])));
  renderLegend();
  renderTimeline();
}
function renderLegend() {
  if (measure === 'region') {
    legend.innerHTML = `<div class="keys">${REGIONS.map((r) => `<span><i style="background:${r.color}"></i>${esc(r.label)}</span>`).join('')}</div>`;
    return;
  }
  const m = MEASURES[measure];
  const rows = legendFor(measure);
  const steps = rows.slice(0, -1);
  /* a strip of colour steps with the threshold values written at each boundary */
  legend.innerHTML = `<div class="strip">${steps.map((r) => `<i style="background:${r.color}" title="${esc(r.label)}"></i>`).join('')}</div>
    <div class="ticks">${m.thresholds.map((t, i) => `<span style="left:${(((i + 1) / steps.length) * 100).toFixed(2)}%">${esc(m.short(t))}</span>`).join('')}</div>
    <div class="keys"><span><i style="background:${NO_DATA}"></i>No data</span><span class="yr">${year == null ? 'Latest year each country reported' : `Year ${year}`}</span></div>`;
}
/* ---------- time slider: replay a statistic year by year ---------- */
let year = null;               // null = each country's latest year
const statHist = new Map();    // key -> { s, d }
const timeline = $('#timeline'), yearIn = $('#year'), yearOut = $('#yearOut'), playBtn = $('#play');
let playTimer = null;
/** [value, year] of the chosen statistic for a country: the chosen year (or up to 2 years before it), else its latest. */
function statAt(rec) {
  const m = MEASURES[measure];
  if (!m.key || !rec) return null;
  if (year == null) return rec.stats?.[m.key] || null;
  const h = statHist.get(m.key)?.d;
  const vals = h?.values?.[rec.iso3];
  if (!vals) return null;
  for (let y = year; y >= Math.max(h.from, year - 2); y--) { const v = vals[y - h.from]; if (v != null) return [v, y]; }
  return null;
}
async function loadStatHistory(key) {
  if (statHist.has(key)) return;
  statHist.set(key, { s: 'loading' });
  renderTimeline();
  try { statHist.set(key, { s: 'ok', d: await api.statHistory(key) }); } catch (err) { statHist.set(key, { s: 'err', e: err.message }); }
  renderTimeline();
}
function renderTimeline() {
  const m = MEASURES[measure];
  const h = m.key && statHist.get(m.key);
  timeline.hidden = !m.key;
  if (!m.key) return;
  const ok = h?.s === 'ok' && h.d.from != null;
  yearIn.disabled = !ok; playBtn.disabled = !ok;
  if (ok) { yearIn.min = h.d.from; yearIn.max = h.d.to + 1; yearIn.value = year ?? h.d.to + 1; }
  yearOut.textContent = !h || h.s === 'loading' ? 'Loading years…' : h.s === 'err' ? 'History unavailable' : !ok ? 'No history saved yet' : year == null ? 'Latest' : String(year);
  /* only when it changes: replacing the icon on every step can lose a click on Pause */
  const icon = playTimer ? 'pause' : 'play';
  if (playBtn.dataset.icon === icon) return;
  playBtn.dataset.icon = icon;
  playBtn.innerHTML = playTimer ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>';
  playBtn.setAttribute('aria-label', playTimer ? 'Pause' : 'Play the years');
}
function setYear(y) {
  const h = statHist.get(MEASURES[measure].key)?.d;
  year = !h || y == null || y > h.to ? null : y;
  paintGlobe();
}
yearIn.addEventListener('input', () => { const y = +yearIn.value; stopPlay(); setYear(y); });
function stopPlay() { clearInterval(playTimer); playTimer = null; renderTimeline(); }
playBtn.addEventListener('click', () => {
  if (playTimer) return stopPlay();
  const h = statHist.get(MEASURES[measure].key)?.d;
  if (!h) return;
  setYear(year == null || year >= h.to ? h.from : year + 1);
  runPlay();
  renderTimeline();
});
function runPlay() {
  clearInterval(playTimer);
  playTimer = setInterval(() => {
    const h = statHist.get(MEASURES[measure].key)?.d;
    if (!h || year == null || year >= h.to) { stopPlay(); setYear(null); return; }
    setYear(year + 1);
  }, (reduce ? 1200 : 650) / getSpeed());
}
playBtn.insertAdjacentHTML('afterend', speedMenu());
onSpeed(() => { if (playTimer) runPlay(); });

colorBy.addEventListener('change', () => {
  stopPlay();
  year = null;
  measure = colorBy.value in MEASURES ? colorBy.value : 'region';
  if (MEASURES[measure].key) loadStatHistory(MEASURES[measure].key);
  try { localStorage.setItem('wm:measure', measure); } catch { /* fine */ }
  paintGlobe();
});
try { const m = localStorage.getItem('wm:measure'); if (m && m in MEASURES) { measure = m; colorBy.value = m; } } catch { /* fine */ }
if (MEASURES[measure].key) loadStatHistory(MEASURES[measure].key);

/* ---------- fold the top-left box away ---------- */
const top = $('.top'), foldBtn = $('#fold');
function setFolded(on, save = true) {
  top.classList.toggle('folded', on);
  foldBtn.setAttribute('aria-expanded', String(!on));
  foldBtn.setAttribute('aria-label', on ? 'Show search and map colours' : 'Hide search and map colours');
  if (save) try { localStorage.setItem('wm:folded', on ? '1' : '0'); } catch { /* fine */ }
}
foldBtn.addEventListener('click', () => setFolded(!top.classList.contains('folded')));
{ let f = null; try { f = localStorage.getItem('wm:folded'); } catch { /* fine */ } setFolded(f == null ? innerWidth <= 760 : f === '1', false); }
addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== q && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setFolded(false); q.focus(); }
});

/* ---------- true size: carry a country's outline anywhere on the globe ---------- */
const modebar = $('#pickbar');
function startTrueSize() {
  if (!cur?.feat) return;
  const rec = cur;
  const area = rec.area ?? profiles.get(rec.iso3)?.d?.country.areaKm2;
  const say = (carrying, under) => {
    let text;
    if (carrying) text = `Move the mouse to carry <b>${esc(rec.name)}</b> anywhere, then click to drop it.`;
    else {
      const u = under?.rec && !under.rec.stub && under.rec !== rec ? under.rec : null;
      const ratio = u?.area && area ? (u.area > area ? `${esc(u.name)} is ${num(u.area / area, 1)}× bigger` : `${esc(rec.name)} is ${num(area / u.area, 1)}× bigger`) : '';
      text = u
        ? `<b>${esc(rec.name)}</b> (${num(area)} km²) is now over <b>${esc(u.name)}</b>${u.area ? ` (${num(u.area)} km²)` : ''}${ratio ? `: ${ratio}` : ''}.`
        : `Dropped <b>${esc(rec.name)}</b> (${num(area)} km²).`;
      text += ' The globe turned to face it, so both are shown at true size. Click the outline to pick it up again.';
    }
    modebar.innerHTML = `<span>${text}</span><button id="sizeDone">Done</button>`;
    modebar.hidden = false;
    $('#sizeDone').onclick = () => stopTrueSize();
  };
  globe.startGhost(rec.feat, globeFill(rec.iso3) || '#ffd25c', rec.name.toUpperCase(), say);
  say(!matchMedia('(pointer: coarse)').matches);
  if (matchMedia('(pointer: coarse)').matches) modebar.querySelector('span').textContent = `Tap anywhere to move ${rec.name} there. On a globe its size stays true.`;
}
function stopTrueSize() { globe.stopGhost(); modebar.hidden = true; }

/* ---------- quiz ---------- */
const quiz = createQuiz($('#quiz'), {
  countries: () => countries,
  globe: { select: (...a) => globe?.select(...a), focusFeature: (f) => globe?.focusFeature(f), zoomOut: () => globe?.reset() },
  onStart: () => { if (history?.active) history.close({ reset: false }); if (cur || comparing) closePanel(); stopTrueSize(); tip.hidden = true; document.body.classList.add('quizzing'); },
  onEnd: () => { document.body.classList.remove('quizzing'); globe?.reset(); },
});
$('#quizBtn').onclick = () => quiz.start({ label: 'World' });

/* ---------- selection ---------- */
function select(rec) {
  if (quiz.active) { quiz.click(rec); return; }
  if (history?.active) history.close({ reset: false });
  globe.glow(null);
  if (globe.ghost) stopTrueSize();
  if (comparing && !rec.stub && rec !== comparing.a) { comparing.b = rec; showPair(); return; }
  if (comparing) endCompare();
  if (capCard.open && capCard.rec !== rec) closeCapital(false);
  if (curPlace) closePlace(false);
  globe.setMark(null);
  cur = rec;
  tip.hidden = true;
  setHash(rec.stub ? '' : rec.iso3);
  if (!rec.stub) { saved.addRecent(rec.iso3); loadAll(rec); loadNews(rec); }
  render();
  globe.setArea(viewArea());
  globe.select(rec.feat || null, rec.stub ? null : globeFill(rec.iso3));
  applyArt();
  globe.setPin(null);
  if (rec.feat) globe.focusFeature(rec.feat);
  else if (rec.center) { globe.setPin(rec.center, rec.name); globe.focusPoint(rec.center); }
  pinCapital(rec);
  $('#hint').style.opacity = 0;
  document.body.classList.add('panel-open');
}

function closePanel(reset = true) {
  closeCapital(false);
  globe.glow(null);
  if (globe.ghost) stopTrueSize();
  cur = null;
  comparing = null;
  $('#pickbar').hidden = true;
  panel.hide();
  applyArt();
  document.body.classList.remove('panel-open');
  setHash('');
  globe.setArea(viewArea());
  if (reset) globe.reset();
}

/* ---------- places of interest ---------- */
const placeCard = $('#placecard');
function openPlace(P) {
  if (quiz.active) return;
  if (history?.active) history.close({ reset: false });
  if (cur || comparing) closePanel(false);
  globe.select(null); globe.setPin(null); globe.setMark(null);
  tip.hidden = true;
  curPlace = P;
  globe.setActivePlace(P);
  renderPlace();
  document.body.classList.add('panel-open', 'place-open');
  globe.setArea(viewArea());
  globe.flyToPoint(P.ll, P.z);
  setHash(`place:${P.id}`);
  $('#hint').style.opacity = 0;
  $('#placesList').hidden = true;
  document.body.classList.remove('places-open');
  $('#placesBtn').setAttribute('aria-expanded', 'false');
}
function closePlace(reset = true) {
  if (!curPlace) return;
  curPlace = null;
  globe.setActivePlace(null);
  placeCard.hidden = true; placeCard.innerHTML = '';
  document.body.classList.remove('place-open');
  if (!cur) document.body.classList.remove('panel-open');
  setHash('');
  globe.setArea(viewArea());
  if (reset) globe.reset();
}
function renderPlace() {
  const P = curPlace, K = PLACE_KINDS[P.kind];
  const rec = P.iso3 && byIso3.get(P.iso3);
  placeCard.style.setProperty('--accent', K.color);
  placeCard.innerHTML = `
    <div class="ph pl">
      <div class="kicker"><span class="pdot" style="background:${K.color}" aria-hidden="true">${esc(K.glyph)}</span>${esc(K.one)}</div>
      <h2>${esc(P.name)}</h2>${P.tag ? `<div class="ptag">${esc(P.tag)}</div>` : ''}
      <div class="sub">${esc(P.where)} · ${esc(fmtLatLon(P.ll))}</div>
      <button class="x" data-act="close" aria-label="Close">×</button>
    </div>
    <div class="sec"><div class="stats">${P.stats.map(([k, v]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v sm">${esc(v)}</div></div>`).join('')}</div></div>
    <div class="sec"><h3>Did you know?</h3><ul class="facts">${P.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>
    <div class="sec acts">
      ${rec ? `<button class="act" data-act="country">${flagHTML(rec)} Open ${esc(rec.name)}</button>` : ''}
      <a class="act" href="${esc(P.wiki)}" target="_blank" rel="noopener">Read more on Wikipedia</a>
    </div>
    <div class="sec"><h3>More ${esc(P.tag || K.label.toLowerCase())}</h3><div class="near">${(P.tag ? placeRecs.filter((x) => x.tag === P.tag && x !== P) : []).concat(placeRecs.filter((x) => x.kind === P.kind && x !== P && (!P.tag || x.tag !== P.tag))).slice(0, 6).map((x) => `<button data-place="${esc(x.id)}"><b>${esc(x.name)}</b><span>${esc(x.where)}</span></button>`).join('')}</div></div>`;
  placeCard.hidden = false;
  placeCard.scrollTop = 0;
}
placeCard.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'close') closePlace();
  else if (b.dataset.act === 'country') { const r = curPlace?.iso3 && byIso3.get(curPlace.iso3); if (r) select(r); }
  else if (b.dataset.place) { const P = placeRecs.find((x) => x.id === b.dataset.place); if (P) openPlace(P); }
});
/* the Places button: a list with tabs per kind, a filter box and a random pick */
let placeTab = 'all', placeFilter = '';
const nrm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const TAG_ORDER = ['New 7 Wonders', 'Ancient 7 Wonders', 'New 7 Wonders of Nature'];
function renderPlacesList() {
  const L = $('#placesList');
  const tabs = [['all', `All (${placeRecs.length})`], ...Object.entries(PLACE_KINDS).map(([k, K]) => [k, K.label])];
  if (!L.querySelector('.ptabs')) {
    L.innerHTML = `<div class="ptop"><div class="pfind"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input id="pq" type="search" placeholder="Filter places" autocomplete="off" aria-label="Filter places"></div><button class="mini" data-act="random" title="Fly to a random place">🎲 Surprise me</button></div>
      <form class="pcoord" autocomplete="off"><label for="pll">Go to coordinates</label><div><input id="pll" placeholder="e.g. 21.03, 105.85 or 48°52'N 2°21'E" aria-label="Latitude and longitude"><button class="mini" type="submit">Go</button></div><small class="perr" hidden>Type latitude then longitude, like 21.03, 105.85.</small></form>
      <div class="ptabs" role="tablist"></div><div class="pbody"></div>`;
    L.querySelector('.pcoord').addEventListener('submit', (e) => {
      e.preventDefault();
      const ll = parseCoords(L.querySelector('#pll').value);
      L.querySelector('.perr').hidden = !!ll;
      if (!ll) return;
      L.hidden = true; document.body.classList.remove('places-open'); $('#placesBtn').setAttribute('aria-expanded', 'false');
      goToCoords(ll);
    });
    L.querySelector('#pq').addEventListener('input', (e) => { placeFilter = nrm(e.target.value.trim()); if (placeFilter) placeTab = 'all'; renderPlacesList(); });
  }
  L.querySelector('.ptabs').innerHTML = tabs.map(([k, label]) => `<button role="tab" aria-selected="${k === placeTab}" data-tab="${k}"${k !== 'all' ? ` style="--tc:${PLACE_KINDS[k].color}"` : ''}>${esc(label)}</button>`).join('');
  const match = (P) => (placeTab === 'all' || P.kind === placeTab) && (!placeFilter || nrm(`${P.name} ${P.where} ${P.tag || ''}`).includes(placeFilter));
  const groups = [];
  for (const [k, K] of Object.entries(PLACE_KINDS)) {
    const list = placeRecs.filter((P) => P.kind === k && match(P));
    if (!list.length) continue;
    if (k === 'built' || k === 'natural') {
      /* the famous lists first, as their own groups */
      const tags = [...new Set(list.map((P) => P.tag).filter((t) => TAG_ORDER.includes(t)))].sort((a, b) => TAG_ORDER.indexOf(a) - TAG_ORDER.indexOf(b));
      for (const t of tags) groups.push({ K, title: t, list: list.filter((P) => P.tag === t) });
      const rest = list.filter((P) => !TAG_ORDER.includes(P.tag));
      if (rest.length) groups.push({ K, title: tags.length ? `More ${K.label.toLowerCase()}` : K.label, list: rest });
    } else groups.push({ K, title: K.label, list });
  }
  L.querySelector('.pbody').innerHTML = groups.length ? groups.map((g) => `<div class="pg"><h4><span class="pdot" style="background:${g.K.color}">${esc(g.K.glyph)}</span>${esc(g.title)}<em>${g.list.length}</em></h4>
    ${g.list.map((P) => `<button data-place="${esc(P.id)}"${P === curPlace ? ' class="on"' : ''}><b>${esc(P.name)}</b><small>${esc(P.where)}</small></button>`).join('')}</div>`).join('')
    : '<p class="note" style="padding:10px">No places match.</p>';
}
renderPlacesList();
$('#placesBtn').onclick = () => {
  const L = $('#placesList');
  if (history && !$('#historyList').hidden) history.toggleList(false);
  L.hidden = !L.hidden;
  document.body.classList.toggle('places-open', !L.hidden);
  $('#placesBtn').setAttribute('aria-expanded', String(!L.hidden));
  if (!L.hidden) renderPlacesList();
};
$('#placesList').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) { placeTab = b.dataset.tab; renderPlacesList(); return; }
  if (b.dataset.act === 'random') {
    const pool = placeRecs.filter((P) => P !== curPlace && (placeTab === 'all' || P.kind === placeTab));
    openPlace(pool[Math.floor(Math.random() * pool.length)]);
    return;
  }
  if (b.dataset.place) openPlace(placeRecs.find((P) => P.id === b.dataset.place));
});

/* ---------- coordinates: a readout under the pointer, and typed coordinates in search ---------- */
const coordsEl = $('#coords');
function showCoords(ll) {
  if (!ll) { coordsEl.hidden = true; return; }
  coordsEl.textContent = fmtLatLon(ll, 2);
  coordsEl.hidden = false;
}
function goToCoords(ll) {
  if (cur || comparing) closePanel(false);
  if (curPlace) closePlace(false);
  const rec = globe.recAt?.(ll);
  globe.setMark(ll, rec ? `${fmtLatLon(ll)} · ${rec.name}` : fmtLatLon(ll));
  globe.flyToPoint(ll, 7);
  $('#hint').style.opacity = 0;
}
function setHash(h) {
  try { window.history.replaceState(null, '', h ? `#${h}` : location.pathname + location.search); } catch { /* ignore */ }
}

/* ---------- compare two countries ---------- */
function startCompare() {
  if (!cur || cur.stub) return;
  closeCapital(false);
  comparing = { a: cur, b: null };
  const bar = $('#pickbar');
  bar.innerHTML = `<span>Pick a country to compare with <b>${esc(cur.name)}</b>: click it on the globe or search for it.</span><button id="pickCancel">Cancel</button>`;
  bar.hidden = false;
  $('#pickCancel').onclick = () => { endCompare(); render(); };
  globe.reset();
  globe.select(cur.feat || null, COMPARE[0]);
  applyArt();
  q.focus();
}
function endCompare() {
  comparing = null;
  $('#pickbar').hidden = true;
}
function showPair() {
  const { a, b } = comparing;
  $('#pickbar').hidden = true;
  cur = a;
  tip.hidden = true;
  setHash(`${a.iso3}-${b.iso3}`);
  saved.addRecent(b.iso3);
  loadAll(a); loadAll(b);
  render();
  globe.setArea(viewArea());
  globe.select(a.feat || null, COMPARE[0]);
  globe.selectSecond(b.feat || null, COMPARE[1]);
  applyArt();
  if (a.feat && b.feat) globe.focusPair(a.feat, b.feat);
  document.body.classList.add('panel-open');
  $('#hint').style.opacity = 0;
}

/* ---------- drawing the panel from whatever has loaded ---------- */
const part = (map, rec) => map.get(rec.iso3) || LOADING;
const bundle = (rec) => ({ rec, profile: rec.stub ? { s: 'ok' } : part(profiles, rec), weather: rec.stub ? { s: 'ok' } : part(weathers, rec), history: part(histories, rec) });
function render() {
  if (capCard.open && capCard.rec === cur) renderCapital(cur);
  if (comparing?.b) panel.showCompare({ a: bundle(comparing.a), b: bundle(comparing.b) });
  else if (cur) {
    const b = bundle(cur);
    panel.show({ ...b, starred: saved.isFav(cur.iso3), news: cur.stub ? { s: 'ok', d: { articles: [] } } : part(newsBy, cur), facts: funFacts(cur, b.profile.d, b.history.d, countries) });
  }
}

/* ---------- data loading ---------- */
function loadAll(rec) { loadProfile(rec); loadHistory(rec); }

async function loadProfile(rec, force) {
  const have = profiles.get(rec.iso3);
  if (!force && have && have.s !== 'err') { if (have.s === 'ok') loadWeather(rec); return; }
  profiles.set(rec.iso3, LOADING);
  render();
  try {
    profiles.set(rec.iso3, { s: 'ok', d: await api.profile(rec.iso3) });
    pinCapital(rec);
  } catch (err) {
    profiles.set(rec.iso3, { s: 'err', e: err.message });
  }
  render();
  if (profiles.get(rec.iso3).s === 'ok') loadWeather(rec, force);
}
function pinCapital(rec) {
  const d = profiles.get(rec.iso3)?.d;
  const ll = d?.country.capitalLatLon || rec.capitalLL;
  if (cur === rec && !comparing && ll) { globe.setPin(ll, d?.country.capital || rec.capital || 'Capital'); globe.setPinOpen(capCard.rec === rec); }
}

/* ---------- the capital city card ---------- */
function openCapital(rec) {
  if (!rec || rec.stub || comparing || quiz.active) return;
  tip.hidden = true;
  loadCapital(rec);
  if (!weathers.get(rec.iso3)) loadWeather(rec);
  renderCapital(rec);
  document.body.classList.add('capital-open');
  globe.setPinOpen(true);
  refit(rec);
}
/* the card takes room on wide screens: move the country into the space that is left */
function refit(rec) {
  globe.setArea(viewArea());
  if (rec?.feat && innerWidth > 1100) globe.focusFeature(rec.feat);
}
function closeCapital(focusBack = true) {
  if (!capCard.open) return;
  capCard.hide();
  document.body.classList.remove('capital-open');
  globe.setPinOpen(false);
  if (focusBack) { panelEl.focus?.({ preventScroll: true }); if (cur) refit(cur); }
}
function renderCapital(rec = capCard.rec) {
  if (!rec || (capCard.rec && capCard.rec !== rec && !capCard.open)) return;
  capCard.show({ rec, cap: part(capitals, rec), weather: part(weathers, rec), profile: part(profiles, rec), countries });
}
async function loadCapital(rec, force) {
  const have = capitals.get(rec.iso3);
  if (!force && have && have.s !== 'err') return;
  capitals.set(rec.iso3, LOADING);
  if (capCard.rec === rec) renderCapital(rec);
  try {
    capitals.set(rec.iso3, { s: 'ok', d: await api.capital(rec.iso3) });
  } catch (err) {
    capitals.set(rec.iso3, { s: 'err', e: err.message });
  }
  if (capCard.rec === rec) renderCapital(rec);
}

async function loadWeather(rec, force) {
  const have = weathers.get(rec.iso3);
  if (!force && have && (have.s === 'loading' || (have.s === 'ok' && Date.now() - have.at < 10 * 60e3))) { render(); return; }
  weathers.set(rec.iso3, LOADING);
  render();
  try {
    weathers.set(rec.iso3, { s: 'ok', d: await api.weather(rec.iso3), at: Date.now() });
  } catch (err) {
    weathers.set(rec.iso3, { s: 'err', e: err.status === 503 ? 'The weather service could not be reached.' : err.message });
  }
  render();
}

async function loadHistory(rec, force) {
  const have = histories.get(rec.iso3);
  if (!force && have && have.s !== 'err') return;
  histories.set(rec.iso3, LOADING);
  render();
  try {
    histories.set(rec.iso3, { s: 'ok', d: await api.history(rec.iso3) });
  } catch (err) {
    histories.set(rec.iso3, { s: 'err', e: err.message });
  }
  render();
}

async function loadNews(rec, force) {
  const have = newsBy.get(rec.iso3);
  if (!force && have && (have.s === 'loading' || (have.s === 'ok' && Date.now() - have.at < 15 * 60e3))) return;
  newsBy.set(rec.iso3, LOADING);
  render();
  try {
    newsBy.set(rec.iso3, { s: 'ok', d: await api.news(rec.iso3), at: Date.now() });
  } catch (err) {
    newsBy.set(rec.iso3, { s: 'err', e: err.message });
  }
  render();
}

/* Keep the weather fresh while a panel stays open. */
setInterval(() => { for (const rec of shown()) if (!rec.stub) loadWeather(rec, true); }, 10 * 60e3);

async function loadCountries() {
  const banner = $('#banner');
  try {
    countries = await api.countries();
    banner.hidden = true;
  } catch (err) {
    countries = [];
    banner.innerHTML = `Country data is unavailable: ${esc(err.message)}<button id="retryList">Retry</button>`;
    banner.hidden = false;
    $('#retryList').onclick = () => loadCountries();
  }
  attachRecords();
}

/* ---------- search, plus favourites and recent countries when the box is empty ---------- */
const q = $('#q'), res = $('#res');
let hits = [], heads = {}, hi = 0;
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function renderRes() {
  res.innerHTML = hits.map((r, i) => `${heads[i] ? `<li class="head" role="presentation">${esc(heads[i])}</li>` : ''}<li role="option" data-i="${i}" class="${i === hi ? 'on' : ''}">${
    r.kind === 'coords' ? `<span class="pdot" style="background:#ff7a45">⌖</span><span>Go to ${esc(fmtLatLon(r.ll))}</span><small>Coordinates</small>`
    : r.kind === 'place' ? `<span class="pdot" style="background:${r.P.color}">${esc(r.P.glyph)}</span><span>${esc(r.P.name)}</span><small>${esc(PLACE_KINDS[r.P.kind].one)}</small>`
    : `${flagHTML(r)}<span>${esc(r.name)}</span>${saved.isFav(r.iso3) ? '<em class="fav">★</em>' : ''}<small>${esc(r.region || '')}</small>`}</li>`).join('');
  res.hidden = !hits.length;
}
function savedList() {
  heads = {};
  const fav = saved.favourites().map((c) => byIso3.get(c)).filter(Boolean);
  const recent = saved.recent().map((c) => byIso3.get(c)).filter((r) => r && !fav.includes(r)).slice(0, 6);
  if (fav.length) heads[0] = 'Favourites';
  if (recent.length) heads[fav.length] = 'Recently viewed';
  return [...fav, ...recent];
}
function updateHits() {
  const s = norm(q.value.trim());
  hi = 0;
  if (!s) { hits = savedList(); renderRes(); return; }
  heads = {};
  const ll = parseCoords(q.value);
  if (ll) { hits = [{ kind: 'coords', ll }]; renderRes(); return; }
  const cs = countries
    .filter((r) => norm(r.name).includes(s) || (r.officialName && norm(r.officialName).includes(s)) || r.iso3.toLowerCase() === s)
    .sort((a, b) => norm(b.name).startsWith(s) - norm(a.name).startsWith(s))
    .slice(0, 7);
  const ps = s.length >= 2 ? placeRecs.filter((P) => norm(P.name).includes(s)).slice(0, 4).map((P) => ({ kind: 'place', P })) : [];
  hits = [...cs, ...ps];
  if (ps.length && cs.length) heads[cs.length] = 'Places';
  renderRes();
}
q.addEventListener('input', updateHits);
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { hi = Math.min(hits.length - 1, hi + 1); renderRes(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); renderRes(); e.preventDefault(); }
  else if (e.key === 'Enter' && hits[hi]) pick(hits[hi]);
  else if (e.key === 'Escape') { q.value = ''; hits = []; renderRes(); q.blur(); }
});
res.addEventListener('mousedown', (e) => e.preventDefault());
res.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) pick(hits[+li.dataset.i]); });
q.addEventListener('blur', () => setTimeout(() => { res.hidden = true; }, 100));
q.addEventListener('focus', () => updateHits());
function pick(r) { q.value = ''; hits = []; renderRes(); q.blur(); if (r.kind === 'coords') goToCoords(r.ll); else if (r.kind === 'place') openPlace(r.P); else select(r); }

/* ---------- how the picked country looks: plain colour, its flag, or its nature ---------- */
let hlMode = 'flag';
try { const m = localStorage.getItem('wm:hl'); if (HL_MODES.includes(m)) hlMode = m; } catch { /* fine */ }
const hlBox = $('#hlmode');
function setHlMode(m) {
  hlMode = m;
  try { localStorage.setItem('wm:hl', m); } catch { /* fine */ }
  applyArt();
}
hlBox.addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) setHlMode(b.dataset.m); });
let artTicket = 0;
/** Loads what the current mode needs (flag image, nature data) and hands it to the globe. */
async function applyArt() {
  const ticket = ++artTicket;
  for (const b of hlBox.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === hlMode));
  const a = comparing?.b ? comparing.a : cur;
  const b = comparing?.b || null;
  hlBox.hidden = !a?.feat || a.stub;
  if (!globe) return;
  if (hlMode === 'colour' || !a?.feat) { globe.setArt(null); globe.setArt(null, 2); return; }
  if (hlMode === 'flag') {
    const [fa, fb] = await Promise.all([loadFlag(a.iso2), b?.feat ? loadFlag(b.iso2) : null]);
    if (ticket !== artTicket) return;
    globe.setArt(fa ? { mode: 'flag', flag: fa } : null);
    globe.setArt(fb ? { mode: 'flag', flag: fb } : null, 2);
    return;
  }
  globe.setArt(null, 2);
  const [nat, water] = await Promise.all([loadNature(a.feat), loadWater()]);
  if (ticket !== artTicket) return;
  globe.setArt(nat ? { mode: 'nature', nature: nat, water: waterFor(water, a.feat, nat) } : null);
}

/* ---------- controls ---------- */
/* the map buttons fold away into one button; the choice is remembered, and phones start folded */
const ctrls = $('#ctrls'), ctrlsFold = $('#ctrlsFold');
function setCtrlsFolded(on, save = true) {
  ctrls.classList.toggle('folded', on);
  ctrlsFold.setAttribute('aria-expanded', String(!on));
  ctrlsFold.title = on ? 'Show the map buttons' : 'Hide the map buttons';
  ctrlsFold.setAttribute('aria-label', ctrlsFold.title);
  if (save) try { localStorage.setItem('wm:ctrls-folded', on ? '1' : '0'); } catch { /* fine */ }
}
ctrlsFold.onclick = () => setCtrlsFolded(!ctrls.classList.contains('folded'));
{ let f = null; try { f = localStorage.getItem('wm:ctrls-folded'); } catch { /* fine */ } setCtrlsFolded(f == null ? innerWidth <= 760 : f === '1', false); }
$('#zin').onclick = () => globe?.zoomBy(1.6);
$('#zout').onclick = () => globe?.zoomBy(1 / 1.6);
$('#zreset').onclick = () => { if (history?.active) history.close(); else if (cur || comparing) closePanel(); else globe?.reset(); };
/* decorations on or off (stars, city lights, sun glint, aurora, flights, polar ice) */
let decorOn = true;
try { decorOn = localStorage.getItem('wm:decor') !== '0'; } catch { /* fine */ }
function setDecor(v, save = true) {
  if (!globe) return;
  decorOn = v;
  if (decor) decor.on = v; // null until the globe has finished appearing
  globe.setDecor(v);
  $('#zdecor').setAttribute('aria-pressed', String(v));
  if (save) try { localStorage.setItem('wm:decor', v ? '1' : '0'); } catch { /* fine */ }
}
$('#zdecor').onclick = () => setDecor(!decorOn);
$('#znight').onclick = () => {
  if (!globe) return;
  globe.setNight(!globe.night);
  $('#znight').setAttribute('aria-pressed', String(globe.night));
};
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.activeElement === q) return;
  if (history?.active) history.close();
  else if (globe?.ghost) stopTrueSize();
  else if (quiz.active) quiz.stop();
  else if (capCard.open) closeCapital();
  else if (curPlace) closePlace();
  else if (comparing && !comparing.b) { endCompare(); render(); } else if (panel.open) closePanel();
});

let rt;
addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => {
    if (!globe) return;
    globe.resize(viewArea());
    if (comparing?.b?.feat && comparing.a.feat) globe.focusPair(comparing.a.feat, comparing.b.feat);
    else if (cur?.feat) globe.focusFeature(cur.feat);
  }, 150);
});

/* ---------- History mode: empires through time ---------- */
let nightBefore = true, decorBefore = true;
async function makeHistory() {
  /* its own download: most visits never open History, so the globe shouldn't wait for it */
  const { createHistory } = await import('./history/history.js');
  return createHistory({
    globe,
    reduce,
    recOfKey: (k) => featByKey.get(k)?.rec || null,
    setHash,
    tip(html, xy) {
      if (!html) { tip.hidden = true; return; }
      tip.innerHTML = html;
      tip.hidden = false;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = `${clamp(xy[0], w / 2 + 8, innerWidth - w / 2 - 8)}px`;
      tip.style.top = `${clamp(xy[1] - 14, h + 20, innerHeight - 8)}px`;
    },
    onOpen() {
      if (globe.ghost) stopTrueSize();
      if (cur || comparing) closePanel(false);
      if (curPlace) closePlace(false);
      closeCapital(false);
      globe.select(null); globe.setPin(null); globe.setMark(null);
      tip.hidden = true;
      $('#hint').style.opacity = 0;
      $('#placesList').hidden = true; document.body.classList.remove('places-open');
      /* today's countries step back to plain slate, and night is switched off so the empire reads clearly */
      globe.setFills((f) => (f.rec?.stub ? '#2b3c46' : '#34505e'));
      nightBefore = globe.night;
      globe.setNight(false);
      /* no city lights, planes or Places pins from today over an ancient map */
      decorBefore = decorOn;
      setDecor(false, false);
      globe.setPlaces([]);
      globe.setArea(viewArea());
    },
    onClose(reset) {
      paintGlobe();
      globe.setNight(nightBefore);
      $('#znight').setAttribute('aria-pressed', String(nightBefore));
      setDecor(decorBefore, false);
      globe.setPlaces(placeRecs);
      globe.setArea(viewArea());
      if (reset) globe.reset();
    },
    openCountry: (rec) => select(rec),
    openPlace: (id) => { const P = placeRecs.find((x) => x.id === id); if (P) openPlace(P); },
  });
}
$('#historyBtn').onclick = () => {
  if (!history) return;
  $('#placesList').hidden = true; document.body.classList.remove('places-open'); $('#placesBtn').setAttribute('aria-expanded', 'false');
  history.toggleList();
};

/* ---------- start ---------- */
/* The order matters for how fast the page feels: an empty ocean at once, then the light map with its countries
   popping up, while the detailed map and the country list load. The decorations start last. */
const regionOfShape = new Map(Object.entries(SHAPE_REGIONS).flatMap(([region, keys]) => keys.map((k) => [k, region])));
const firstFill = (f) => { const k = f.id || f.properties.name; return measure === 'region' && regionOfShape.has(k) ? regionColor(regionOfShape.get(k), k) : NO_DATA; };
/** Wait for a quiet moment (or half a second at most), so heavy set-up steps don't run back to back. */
const quiet = () => new Promise((resolve) => { if (window.requestIdleCallback) requestIdleCallback(resolve, { timeout: 500 }); else setTimeout(resolve, 60); });

(async function init() {
  const banner = $('#banner');
  const getShapes = (file, opts) => fetch(`/${file}`, opts).then((r) => { if (!r.ok) throw new Error(`${file} missing (HTTP ${r.status})`); return r.json(); }).catch((err) => err);
  globe = createGlobe($('#globe'), {
    reduce,
    onHover: (f, xy) => (history?.active ? history.hoverCountry(f, xy) : showTip(f, xy)),
    onPinHover: (name, xy) => showPinTip(name, xy),
    onPlaceHover: (P, xy) => showPlaceTip(P, xy),
    onPlaceClick: (P) => openPlace(P),
    onCoords: (ll) => showCoords(ll),
    onPinClick: () => { if (cur && !comparing) (capCard.open ? closeCapital() : openCapital(cur)); },
    onClick: (f) => {
      if (quiz.active) { quiz.click(f?.rec || null); return; }
      if (history?.active) { history.clickCountry(f); return; }
      if (f) select(f.rec);
      else if (comparing && !comparing.b) { /* keep picking */ } else if (cur) closePanel(); else if (curPlace) closePlace(false);
    },
  });
  globe.setArea(viewArea());
  setDecor(decorOn, false);

  const lightMap = getShapes('maps/countries-110m.json');
  const fullMap = getShapes('maps/countries-50m.json', { priority: 'low' });
  const list = loadCountries();
  const lightTopo = await lightMap;
  if (!(lightTopo instanceof Error)) globe.showLand(lightTopo, firstFill);
  const topo = await fullMap;
  const failed = [topo, lightTopo].find((t) => t instanceof Error);
  if (failed) {
    banner.textContent = `The map shapes could not be loaded: ${failed.message}. Check the files in client/public/.`;
    banner.hidden = false;
    return;
  }
  await Promise.all([globe.prepareDetail(topo), list]);
  globe.goLive();
  globe.setPlaces(placeRecs);
  attachRecords();
  if (cur) select(cur); // picked from the search box while the map was still loading
  /* fetch the rivers and lakes early, so the Nature look shows up at once */
  if (hlMode === 'nature') loadWater();
  startExtras();
  /* #VNM opens Vietnam; #VNM-LAO opens a comparison */
  const rawHash = decodeURIComponent((location.hash || '').slice(1));
  if (rawHash.startsWith('place:')) { const P = placeRecs.find((x) => x.id === rawHash.slice(6)); if (P) setTimeout(() => openPlace(P), 300); }
  const [h1, h2] = rawHash.toUpperCase().split('-');
  if (h1 && byIso3.has(h1)) {
    setTimeout(() => {
      select(byIso3.get(h1));
      if (h2 && byIso3.has(h2) && h2 !== h1) { comparing = { a: byIso3.get(h1), b: byIso3.get(h2) }; showPair(); }
    }, 300);
  }
})();

/** Clouds, stars, city lights and the rest fade in once the countries are there, one step at a time. */
async function startExtras() {
  const rawHash = decodeURIComponent((location.hash || '').slice(1));
  const openHistory = async () => { history = await makeHistory(); };
  if (rawHash.startsWith('empire:')) { await openHistory(); history.openFromHash(rawHash); }
  await globe.introDone;
  await quiet();
  startClouds($('#sky'), globe, { reduce });
  await quiet();
  decor = startDecor($('#space'), $('#fx'), globe, { reduce, countries: () => countries });
  decor.on = decorOn;
  decor.refresh();
  document.body.classList.add('extras-in');
  await quiet();
  if (!history) await openHistory();
}

window.__map = { get history() { return history; }, select: (c) => { const r = byIso3.get(c); if (r) select(r); }, byIso3, get globe() { return globe; }, compare: (a, b) => { select(byIso3.get(a)); comparing = { a: byIso3.get(a), b: byIso3.get(b) }; showPair(); } };
