/*
 * History mode: an empire on the globe, a time slider from its rise to its fall, era and event cards,
 * cards you can read in order, and "Then and now": how much of today's countries the empire covered,
 * as honest ranges, with today's live population.
 *
 * Words and events: ./rome.js, ./greece.js, ./britain.js, ./japan.js and ./china.js (hand-written). Borders: /history/<empire>-borders.json
 * (scripts/build-history.mjs). Greece adds city-state pins (`cities`) and a "Gods & heroes" myth layer (`myths`).
 * Britain adds a colour legend (`legend`) and "Independence flags" (`flags`) that go up as countries leave.
 * Japan adds "the closed country" (`doors`): in those years the globe goes dark by itself, except for Japan and its four
 * trading gates. It also has "Warring States" (`clans`): a switch that colours each province by the clan that held it.
 * China adds names on the land (`stateNames`: every state, or the dynasty in big letters when there is only one) and a
 * strip above the slider (`pulse`): gold for the years of one China, striped for the years of many.
 */
import { ROME } from './rome.js';
import { GREECE } from './greece.js';
import { BRITAIN } from './britain.js';
import { JAPAN } from './japan.js';
import { CHINA } from './china.js';
import { BUST_CREDIT, caesarBust, laurelBranch, meander } from './roman-art.js';
import { DAVID_CREDIT, davidHead, mythEmblem } from './greek-art.js';
import { STAMP_CREDIT, pennyBlack, perforation } from './british-art.js';
import { WAVE_CREDIT, greatWave, seal } from './japanese-art.js';
import { DRAGON_CREDIT, chinaSeal, inkDragon } from './chinese-art.js';
import { coverRanges, eraAt, fmtPeople, fmtShare, fmtSpan as spanBCAD, fmtYear as yearBCAD, makeScale, peopleRange, rough, rulersAt, snapshotAt } from './model.js';
import * as d3 from 'd3';
import { feature } from 'topojson-client';
import { clamp, esc, flagHTML, flagSrc, num } from '../lib/util.js';
import { getSpeed, speedMenu } from '../lib/speed.js';

/* color: only the square in the list; the map and card colours are in each empire's own file */
export const EMPIRES = [
  { id: 'rome', name: 'Rome', years: '753 BC – 476 AD (East to 1453)', color: '#e03a3e', data: ROME },
  { id: 'greece', name: 'Ancient Greece and Alexander', years: '1600–30 BC (epilogue to 1830)', color: '#3f8fe8', data: GREECE },
  { id: 'britain', name: 'British Empire', years: '1583–1997 (epilogue to today)', color: '#f27fb2', data: BRITAIN },
  { id: 'japan', name: 'Japan', years: '540–1945 (epilogue to today)', color: '#f7f7f5', data: JAPAN },
  { id: 'china', name: 'China', years: '1600 BC – today', color: '#f5c93b', data: CHINA },
];

const KINDS = {
  battle: { label: 'Battle', glyph: '⚔', color: '#e0533d' },
  event: { label: 'Event', glyph: '✦', color: '#e99a2c' },
  person: { label: 'Person', glyph: '♛', color: '#c9a227' },
  myth: { label: 'Myth', glyph: '✧', color: '#3fb6a8' },
  explainer: { label: 'How it worked', glyph: 'i', color: '#4b8fe0' },
  aside: { label: 'Meanwhile elsewhere', glyph: '↗', color: '#56c271' },
};
/* Shippori Mincho has no Vietnamese letters: names such as Trưng get a font that has them, or one letter would look odd */
const VIET = /[ăđơư\u1ea0-\u1ef9]/i;
const VERDICT = {
  legend: { label: 'Legend', cls: 'legend' },
  disputed: { label: 'Disputed', cls: 'disputed' },
  myth: { label: 'Popular myth', cls: 'myth' },
  true: { label: 'Really happened', cls: 'true' },
};
VERDICT.place = { label: 'Real place', cls: 'place' };
KINDS.city = { label: 'City-state', glyph: '◉', color: '#e8eef4' };
KINDS.flag = { label: 'Independence', glyph: '⚑', color: '#ffd25c' };
const kindOf = (ev) => KINDS[ev.kind === 'flag' ? 'flag' : ev.kind === 'city' ? 'city' : ev.kind === 'myth' ? 'myth' : ev.aside ? 'aside' : ev.type] || KINDS.event;

/* each empire's panel dress: header art, the branches around the year, and a picture credit */
const ART = {
  rome: { header: () => `${caesarBust()}${meander()}`, branch: laurelBranch, credit: BUST_CREDIT },
  greece: { header: (item) => `${item?.kind === 'myth' ? mythEmblem(item.id) : davidHead()}${meander()}`, branch: laurelBranch, credit: DAVID_CREDIT },
  britain: { header: () => `${pennyBlack()}${perforation()}`, credit: STAMP_CREDIT },
  japan: { header: () => `${greatWave()}${seal()}`, credit: WAVE_CREDIT },
  china: { header: () => `${inkDragon()}${chinaSeal()}`, credit: DRAGON_CREDIT },
};
/* the lines of an event's routes: `routes` (several) or `route` (one), as [[lat, lon], ...] */
const routesOf = (ev) => ev?.routes || (ev?.route ? [ev.route] : []);

/**
 * hooks: { globe, countries(), recOfKey(key) -> country record, setHash(h), tip(html|null, xy), onOpen(), onClose(),
 *          openCountry(rec), openPlace(id), reduce }
 */
export function createHistory(hooks) {
  const { globe, reduce } = hooks;
  const listEl = document.querySelector('#historyList');
  const card = document.querySelector('#histcard');
  const bar = document.querySelector('#histbar');
  const pickEl = document.querySelector('#histpick');
  /* the colour legend sits on the map, above the bar (on phones it is inside the card instead) */
  const legendEl = document.createElement('details');
  legendEl.id = 'histlegend'; legendEl.className = 'histlegend'; legendEl.hidden = true; legendEl.open = true;
  pickEl.after(legendEl);

  let E = null, borders = null, scale = null;
  let year = 0, era = null, active = null;           // active: the open event, or null for the era card
  let playTimer = null;
  let shown = null, fadeFrom = null, fadeAt = 0;      // border snapshots, for the cross-fade
  let picked = null;                                  // a modern country clicked while in History mode
  let hoverItem = null, hits = [];
  let showAll = false;                                // all countries in the Then and now list
  let mythsOn = false;                                // Greece: the "Gods & heroes" pins
  try { mythsOn = localStorage.getItem('wm:hmyths') === '1'; } catch { /* storage blocked */ }
  let flagsOn = true;                                 // Britain: the "Independence flags"
  try { flagsOn = localStorage.getItem('wm:hflags') !== '0'; } catch { /* storage blocked */ }
  let clansOn = true;                                 // Japan: the clans' lands in the "Warring States"
  try { clansOn = localStorage.getItem('wm:hclans') !== '0'; } catch { /* storage blocked */ }
  let proj = null;                                    // the globe's projection, to find the province under the pointer
  let provinces = null;                               // their shapes, loaded the first time they are needed
  let dark = 0, darkAt = 0;                           // how dark the world is now (0 to 1), and when it was last worked out
  /* years as text: "117 AD", or just "1920" for an empire whose years are all AD (plainYears) */
  const fmtYear = (y) => (E?.plainYears && y > 0 ? String(y) : yearBCAD(y));
  const fmtSpan = (a, b) => (E?.plainYears && a > 0 ? `${a}–${b}` : E?.plainYears && b > 0 ? `${yearBCAD(a)} – ${b}` : spanBCAD(a, b));
  const yearText = (ev) => ev.yearText || fmtYear(ev.year);
  const art = () => ART[E?.id] || null;
  const eraCount = () => E.eras.filter((e) => e.id !== 'epilogue').length;
  const allItems = () => [...E.events, ...(E.cities || []), ...(E.myths || []), ...(E.flags || [])];
  const eraLabel = (e) => (e.id === 'epilogue' ? 'Epilogue' : `Era ${e.n} of ${eraCount()}`);

  /* the real heights of the timeline and the country bar, so that on tablets the CSS can stack things above them */
  const heights = new ResizeObserver(() => {
    const root = bar.parentElement;
    if (bar.offsetHeight) root.style.setProperty('--bar-h', `${bar.offsetHeight}px`);
    if (pickEl.offsetHeight) root.style.setProperty('--pick-h', `${pickEl.offsetHeight}px`);
  });
  heights.observe(bar);
  heights.observe(pickEl);

  /* ---------- the list under the History button ---------- */
  function renderList() {
    listEl.innerHTML = `<p class="hl-intro">Watch an empire rise and fall on the globe, press play to watch it unfold, and see what its land is today.</p>
      ${EMPIRES.map((x) => `<button data-emp="${x.id}" style="--ec:${x.color}"><i></i><b>${esc(x.name)}</b><small>${esc(x.years)}</small></button>`).join('')}`;
  }
  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-emp]');
    if (b) { toggleList(false); open(b.dataset.emp); }
  });
  function toggleList(show = listEl.hidden) {
    listEl.hidden = !show;
    document.body.classList.toggle('history-list-open', show);
    document.querySelector('#historyBtn').setAttribute('aria-expanded', String(show));
    if (show) renderList();
  }

  /* ---------- open and close ---------- */
  async function open(id, at = null, eventId = null) {
    const x = EMPIRES.find((m) => m.id === id);
    if (!x) return;
    const wasOpen = !!E;
    E = x.data;
    for (const c of E.cities || []) c.kind = 'city';
    for (const m of E.myths || []) m.kind = 'myth';
    for (const f of E.flags || []) { f.kind = 'flag'; f.id = `flag-${f.iso3.toLowerCase()}`; f.title = f.name; }
    scale = makeScale(E.scale);
    if (borders && borders.empire !== id) { borders = null; shown = fadeFrom = null; }   // the last empire's shapes must not be drawn with this one's list
    active = null; picked = null; showAll = false;
    if (!wasOpen) hooks.onOpen();   // only once: it remembers how today's map looked, to restore it on close
    document.body.classList.add('history-on');
    bar.hidden = false;
    card.hidden = false;
    const startEra = E.eras[0];
    year = at ?? startEra.year;
    era = eraAt(E.eras, year);
    renderBar();
    renderLegend();
    renderCard();
    globe.setOverlay(layer);
    loadClans();
    if (eventId) openEvent(eventId); else fly(camOf(at == null ? startEra : era));
    if (!borders || borders.empire !== id) {
      card.querySelector('.hc-now')?.classList.add('loading');
      try {
        const r = await fetch(`/history/${id}-borders.json`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        borders = await r.json();
      } catch (err) {
        borders = { empire: id, snapshots: [], shapes: [], error: err.message };
      }
    }
    setYear(year, true);
  }
  function close({ reset = true } = {}) {
    if (!E) return;
    stopPlay();
    E = null; active = null; picked = null;
    globe.setOverlay(null);
    bar.hidden = true; card.hidden = true; pickEl.hidden = true; legendEl.hidden = true;
    card.innerHTML = ''; bar.innerHTML = '';
    document.body.classList.remove('history-on');
    hooks.tip(null);
    hooks.setHash('');
    hooks.onClose(reset);
  }

  const camOf = (e) => (innerWidth <= 760 && e.phoneCamera) || e.camera;
  function fly(cam) { if (cam) globe.flyToLL(cam.ll, cam.z, 1300); }

  /* The address bar holds a link to this year. Not while playing: 20 changes a second make the browser flicker the
     mouse cursor (and Chrome warns about too many). stopPlay writes the year it ended on. */
  const saveLink = () => { if (!playTimer) hooks.setHash(`empire:${E.id}@${year}${active ? `:${active.id}` : ''}`); };

  /* ---------- the year ---------- */
  function setYear(y, force = false) {
    y = clamp(Math.round(y), E.from, E.to);
    const changed = y !== year || force;
    year = y;
    const newEra = eraAt(E.eras, year);
    const eraChanged = newEra !== era;
    era = newEra;
    if (active && !active.kind && active.era !== era.id) active = null;   // city and myth cards stay open
    const snap = snapshotAt(borders, year);
    if (snap !== shown) { fadeFrom = shown; shown = snap; fadeAt = performance.now(); }
    updateClans();
    if (changed) {
      saveLink();
      renderBarYear();
      renderLegend();
      if (eraChanged || force) renderCard(); else renderNow();
      renderPick();
      globe.redraw();
    }
  }

  /* ---------- the bar along the bottom: eras, event ticks, slider and the play button ---------- */
  function renderBar() {
    const pct = (y) => (scale.toX(y) / 10).toFixed(3);
    bar.style.setProperty('--ec', E.color);
    bar.dataset.theme = E.id;
    bar.innerHTML = `
      <div class="hb-l">
        <button class="mini icon" data-act="play" aria-label="Play through time"><svg class="i-play" viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg><svg class="i-pause" viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg></button>
        ${speedMenu()}
        ${E.myths ? `<button class="mini hb-myths" data-act="myths" aria-pressed="${mythsOn}" title="Show the places of the Greek myths"><i></i>Gods &amp; heroes</button>` : ''}
        ${E.flags ? `<button class="mini hb-myths" data-act="flags" aria-pressed="${flagsOn}" title="Show each country's flag from the year it left the empire"><i></i>Independence flags</button>` : ''}
        ${E.clans ? `<button class="mini hb-myths" data-act="clans" aria-pressed="${clansOn}" title="Show which clan held each province, ${E.clans.from}–${E.clans.to}"><i></i>${esc(E.clans.title)}</button>` : ''}
      </div>
      <div class="hb-track">
        <div class="hb-eras">${E.eras.map((e, i) => `<button data-era="${e.id}" style="left:${pct(e.from)}%;width:${(pct(Math.min(e.to + 1, E.to)) - pct(e.from)).toFixed(3)}%" class="${i % 2 ? 'odd' : ''}${e.id === 'epilogue' ? ' epi' : ''}" title="${esc(e.title)} (${esc(fmtSpan(e.from, e.to))})"><span>${e.id === 'epilogue' ? 'Epilogue' : pct(e.to) - pct(e.from) < 7 && E.clans ? e.n : `${e.n}. ${esc(e.short || e.title)}`}</span></button>`).join('')}</div>
        ${E.pulse ? `<div class="hb-pulse" aria-hidden="true">${E.pulse.map(([a, b, one]) => `<i class="${one ? 'one' : 'many'}" style="left:${pct(a)}%;width:${(pct(Math.min(b + 1, E.to)) - pct(a)).toFixed(3)}%"></i>`).join('')}</div>` : ''}<div class="hb-ticks">${E.events.map((ev) => `<button data-ev="${ev.id}" style="left:${pct(ev.year)}%;--tc:${kindOf(ev).color}" aria-label="${esc(ev.title)}, ${esc(yearText(ev))}"></button>`).join('')}<div class="hb-tip" hidden></div></div>
        <input type="range" min="0" max="1000" step="1" aria-label="Year">
      </div>
      <div class="hb-r">
        <output class="hb-year"></output>
        <button class="mini icon hb-x" data-act="close" aria-label="Leave History mode" title="Back to today">×</button>
      </div>`;
    const ticks = bar.querySelector('.hb-ticks'), tip = ticks.querySelector('.hb-tip');
    /* ticks sit close together, so a tap or click anywhere on the strip picks the nearest event (within 18px) */
    const nearest = (clientX) => {
      let best = null, bd = 18;
      for (const t of ticks.querySelectorAll('[data-ev]')) {
        const r = t.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - clientX);
        if (d < bd) { bd = d; best = t; }
      }
      return best;
    };
    ticks.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const t = nearest(e.clientX);
      for (const x of ticks.querySelectorAll('[data-ev].hover')) x.classList.toggle('hover', x === t);
      if (!t) { tip.hidden = true; return; }
      t.classList.add('hover');
      const ev = E.events.find((x) => x.id === t.dataset.ev);
      tip.innerHTML = `<b>${esc(ev.title)}</b> · ${esc(yearText(ev))}`;
      tip.hidden = false;
      tip.style.left = `${clamp(t.offsetLeft, tip.offsetWidth / 2, ticks.offsetWidth - tip.offsetWidth / 2)}px`;
    });
    ticks.addEventListener('pointerleave', () => { tip.hidden = true; for (const x of ticks.querySelectorAll('.hover')) x.classList.remove('hover'); });
    ticks.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = e.detail === 0 ? e.target.closest('[data-ev]') : nearest(e.clientX);   // detail 0 = keyboard
      if (!t) return;
      tip.hidden = true;
      stopPlay();
      openEvent(t.dataset.ev);
    });
    const input = bar.querySelector('input');
    input.addEventListener('input', () => { stopPlay(); setYear(scale.toYear(+input.value)); });
    renderBarYear();
  }
  function renderBarYear() {
    const input = bar.querySelector('input');
    if (!input) return;
    input.value = String(scale.toX(year));
    bar.querySelector('.hb-year').innerHTML = `<b>${esc(fmtYear(year))}</b><small>${esc(eraLabel(era))}</small>`;
    const mb = bar.querySelector('[data-act=myths]');
    if (mb) mb.setAttribute('aria-pressed', String(mythsOn));
    bar.querySelector('[data-act=flags]')?.setAttribute('aria-pressed', String(flagsOn));
    bar.querySelector('[data-act=clans]')?.setAttribute('aria-pressed', String(clansOn));
    for (const b of bar.querySelectorAll('[data-era]')) b.classList.toggle('on', b.dataset.era === era.id);
    for (const t of bar.querySelectorAll('[data-ev]')) t.classList.toggle('on', t.dataset.ev === active?.id);
    /* the button holds both icons and only a class changes, so the element under the pointer never changes
       while playing (replacing the icon on every tick made clicks on Pause get lost) */
    const playBtn = bar.querySelector('[data-act=play]');
    playBtn.classList.toggle('playing', !!playTimer);
    playBtn.setAttribute('aria-label', playTimer ? 'Pause' : 'Play through time');
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !E) return;
    const act = b.dataset.act;
    if (b.dataset.era) { stopPlay(); goEra(b.dataset.era); }
    else if (act === 'play') togglePlay();
    else if (act === 'myths') setMyths(!mythsOn);
    else if (act === 'flags') setFlags(!flagsOn);
    else if (act === 'clans') setClans(!clansOn);
    else if (act === 'close') close();
  });
  function setMyths(on) {
    mythsOn = on;
    try { localStorage.setItem('wm:hmyths', on ? '1' : '0'); } catch { /* storage blocked */ }
    if (!on && active?.kind === 'myth') backToEra();
    renderBarYear();
    globe.redraw();
  }

  function setFlags(on) {
    flagsOn = on;
    try { localStorage.setItem('wm:hflags', on ? '1' : '0'); } catch { /* storage blocked */ }
    if (!on && active?.kind === 'flag') backToEra();
    renderBarYear();
    renderLegend();
    globe.redraw();
  }

  /** Is the country closed this year? */
  const closedNow = () => !!E?.doors && year >= E.doors.from && year < E.doors.to;

  /* ---------- Japan: which clan held which province ---------- */
  const inClanYears = () => !!E?.clans && year >= E.clans.from && year <= E.clans.to;
  const clansNow = () => clansOn && inClanYears() && !!provinces;
  const clanOf = (id) => E.clans.clans[id] || E.clans.small;
  async function loadClans() {
    const def = E?.clans;
    if (!def || provinces) return;
    try {
      const r = await fetch(def.file);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const topo = await r.json();
      provinces = feature(topo, topo.objects.provinces).features.map((f) => ({ name: f.properties.prov, f, c: d3.geoCentroid(f), area: d3.geoArea(f), id: null, was: null, at: 0 }));
      updateClans();
      renderLegend();
      globe.redraw();
    } catch { /* the switch then changes nothing, and Japan keeps its one colour */ }
  }
  /** Work out who holds each province this year. One that changes hands fades to its new colour. */
  function updateClans() {
    if (!provinces || !inClanYears()) return;
    const now = performance.now();
    for (const p of provinces) {
      const id = E.clans.holder(p.name, year);
      if (id === p.id) continue;
      p.was = p.id; p.id = id; p.at = now;
    }
  }
  function setClans(on) {
    clansOn = on;
    try { localStorage.setItem('wm:hclans', on ? '1' : '0'); } catch { /* storage blocked */ }
    /* switched on in another time: go to the years it is about */
    if (on && !inClanYears()) goEra(E.clans.era);
    hooks.tip(null);
    renderBarYear();
    renderLegend();
    globe.redraw();
  }

  /* ---------- what the colours mean ---------- */
  /** Rows for the kinds of land on the map this year, plus the flags once the first one is up. */
  function legendRows() {
    const here = new Set(shown ? shown.shapes.map((i) => borders.shapes[i].name) : []);
    const clans = clansNow();
    const rows = E.legend.filter((l) => here.has(l.name) && !(clans && l.name === E.clans.replaces)).map((l) => `<li><i style="background:${E.shapeColors[l.name]}"></i><span><b>${esc(l.name)}</b>${esc(l.text)}</span></li>`);
    if (E.stateNames && shown) {
      /* the biggest states of the year: the rest are named on the map */
      const size = {};
      for (const i of shown.shapes) { const q = borders.shapes[i]; if (!E.legend.some((l) => l.name === q.name)) size[q.name] = (size[q.name] || 0) + q.area; }
      const names = Object.keys(size).sort((a, b) => size[b] - size[a]);
      for (const n of names.slice(0, 7)) rows.push(`<li><i style="background:${E.shapeColors[n]}"></i><span><b>${esc(n)}</b></span></li>`);
      if (names.length > 7) rows.push(`<li class="note"><span>And ${names.length - 7} more, named on the map</span></li>`);
    }
    const up = flagsOn && E.flags ? E.flags.filter((f) => f.year <= year).length : 0;
    if (clans) {
      /* the biggest clans of the year: the rest are named on the map */
      const size = {};
      for (const p of provinces) size[p.id] = (size[p.id] || 0) + p.area;
      for (const id of Object.keys(size).filter(Boolean).sort((a, b) => size[b] - size[a]).slice(0, 4)) rows.push(`<li><i style="background:${clanOf(id).color}"></i><span><b>${esc(clanOf(id).name)}</b>${esc(clanOf(id).lead)}</span></li>`);
      if (size['']) rows.push(`<li><i style="background:${E.clans.small.color}"></i><span><b>${esc(year === E.clans.split ? 'Neither side' : E.clans.small.name)}</b>${esc(year === E.clans.split ? 'Divided, or stayed out of the war' : 'Local families, temples and villages')}</span></li>`);
      rows.push('<li class="note"><span>Main holder of each province. Approximate.</span></li>');
    }
    if (closedNow()) rows.push(`<li><i class="fl">⛩</i><span><b>Four open doors</b>The rest of the world is dark while Japan is closed, ${E.doors.from}–${E.doors.to}</span></li>`);
    if (up) rows.push(`<li><i class="fl">⚑</i><span><b>Flags: ${up} independent ${up === 1 ? 'country' : 'countries'}</b>Gold edge: left in the last 5 years</span></li>`);
    return rows.join('');
  }
  let legendWas = '';
  function renderLegend() {
    const rows = E?.legend && borders?.empire === E.id && !borders.error ? legendRows() : '';
    legendEl.hidden = !rows;
    if (rows !== legendWas) { legendWas = rows; legendEl.innerHTML = `<summary>What the colours mean</summary><ul>${rows}</ul>`; }
    const inCard = card.querySelector('.hc-legend');
    if (inCard) inCard.innerHTML = rows;
  }

  /* play: at 1× one step every 50 ms. Slower speeds skip ticks, faster ones take several steps in one tick */
  function togglePlay() {
    if (playTimer) { stopPlay(); return; }
    active = null;
    if (year >= E.to) setYear(E.from);
    let due = 0;
    playTimer = setInterval(() => {
      let y = year;
      for (due += getSpeed(); due >= 1; due--) {
        const x = scale.toX(y) + (reduce ? 4 : 1.25);
        if (x >= 1000) { setYear(E.to); stopPlay(); return; }
        y = Math.max(scale.toYear(x), y + 1);
      }
      if (y !== year) setYear(y);
    }, reduce ? 200 : 50);
    renderBarYear();
  }
  function stopPlay() { if (!playTimer) return; clearInterval(playTimer); playTimer = null; if (E) { saveLink(); renderBarYear(); } }

  function goEra(id) {
    const e = E.eras.find((x) => x.id === id);
    if (!e) return;
    active = null; picked = null; showAll = false;
    setYear(e.year, true);
    fly(camOf(e));
    renderBarYear();
  }
  function openEvent(id) {
    const ev = allItems().find((x) => x.id === id);
    if (!ev) return;
    stopPlay();
    picked = null;
    active = ev;
    if (ev.kind === 'myth' && !mythsOn) setMyths(true);
    if (ev.kind === 'flag') { if (!flagsOn) setFlags(true); if (year < ev.year) setYear(ev.year, true); }
    if (ev.kind) hooks.setHash(`empire:${E.id}@${year}:${ev.id}`);   // cities and myths keep the year
    else setYear(ev.year, true);
    renderCard();
    renderBarYear();
    const pts = routesOf(ev).flat();
    if (ev.camera) fly(ev.camera);
    else if (pts.length) {
      const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1]);
      const span = Math.max(Math.max(...lats) - Math.min(...lats), (Math.max(...lons) - Math.min(...lons)) * 0.7);
      globe.flyToLL([(Math.max(...lats) + Math.min(...lats)) / 2, (Math.max(...lons) + Math.min(...lons)) / 2], clamp(60 / Math.max(span, 4), 1.6, 8), 1300);
    } else globe.flyToLL(ev.ll, zoomFor(ev), 1300);
  }
  /* how close to fly in: cities and myths are small places, so closer than an event */
  const zoomFor = (ev) => (ev.aside ? 2.4 : ev.kind === 'flag' ? 4 : ev.kind ? 26 : 6);
  function backToEra() { active = null; if (!E) return; renderCard(); renderBarYear(); hooks.setHash(`empire:${E.id}@${year}`); fly(camOf(era)); }

  /* ---------- Then and now ---------- */
  function thenAndNow() {
    const snap = shown;
    if (!borders) return { loading: true };
    if (borders.error) return { error: borders.error };
    if (!snap) return { gap: true };
    const ranges = coverRanges(snap.cover, era.margin, era.fixed || {});
    const recOf = (id) => hooks.recOfKey(id);
    const people = peopleRange(ranges, (id) => hooks.recOfKey(id)?.population);
    /* biggest shares first; among equal shares (many countries are 100% inside), the more populous first */
    const pop = (id) => recOf(id)?.population || 0;
    ranges.sort((a, b) => Math.round(b.share * 10) - Math.round(a.share * 10) || pop(b.id) - pop(a.id));
    const mostly = ranges.filter((r) => r.share >= 0.5).length;
    const partly = ranges.filter((r) => r.share < 0.5).length;
    return { snap, ranges, people, mostly, partly, recOf };
  }
  const areaText = (a, m) => {
    if (!a) return '–';
    const lo = a * (1 - m), hi = a * (1 + m);
    if (hi >= 1e6) return `about ${(lo / 1e6).toFixed(1)}–${(hi / 1e6).toFixed(1)} million km²`;
    return `about ${num(rough(lo))}–${num(rough(hi))} km²`;
  };

  /* ---------- the card on the right ---------- */
  const placeholder = (prompt) => `<div class="minh"><span>✍️ Still to write</span><p>${esc(prompt)}</p></div>`;

  /* ---------- the visitor's own notes: one box per card, kept in this browser (accounts come later) ---------- */
  const noteKey = (kind, id) => `wm:hnotes:${E.id}:${kind}:${id}`;
  const readNote = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  function writeNote(k, v) { try { if (v.trim()) localStorage.setItem(k, v); else localStorage.removeItem(k); return true; } catch { return false; } }
  function notesHTML(kind, id) {
    const k = noteKey(kind, id), v = readNote(k);
    return `<div class="sec hc-mine"><h3>My notes</h3>
      <textarea data-note="${esc(k)}" rows="4" maxlength="5000" aria-label="My notes"
        placeholder="Your thoughts, questions, things to look up… Only you can see these.">${esc(v)}</textarea>
      <div class="hn-foot"><span class="hn-state">${v ? 'Saved in this browser' : 'Saved in this browser as you type'}</span>
        <button class="mini" data-act="clearnote"${v ? '' : ' hidden'}>Clear</button></div>
    </div>`;
  }
  const paras = (t) => t.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim())}</p>`).join('');

  function renderCard() {
    if (!E) return;
    card.style.setProperty('--accent', active ? kindOf(active).color : E.color);
    card.dataset.theme = E.id;   // Rome's panel dresses up: red patterned cloth, gold lines, Caesar's bust
    card.innerHTML = active ? eventHTML(active) : eraHTML();
    card.scrollTop = 0;
    renderNow();
  }
  function head(kicker, title, sub) {
    return `<div class="hc-h">
      <div class="kicker">${kicker}</div>
      <h2${VIET.test(title) ? ' class="viet"' : ''}>${esc(title)}</h2>
      <div class="sub">${sub}</div>
      <button class="x" data-act="close" aria-label="Leave History mode" title="Back to today">×</button>
      ${art() ? art().header(active) : ''}
    </div>`;
  }
  function eraHTML() {
    const e = era;
    const evs = E.events.filter((x) => x.era === e.id).sort((a, b) => a.year - b.year);
    return `${head(`<span class="edot" style="background:${E.color}"></span>History · ${esc(E.name)}`, e.title, `${esc(eraLabel(e))} · ${esc(fmtSpan(e.from, e.to))}`)}
      <div class="sec hc-now"></div>
      <div class="sec"><h3>The story</h3>${e.note ? paras(e.note) : placeholder(e.prompt)}</div>
      ${e.gained ? `<div class="sec"><h3>Who gained, who paid</h3><div class="ledger"><div><b>Gained</b>${esc(e.gained)}</div><div><b>Paid</b>${esc(e.paid)}</div></div></div>` : ''}<div class="sec hc-tn"></div>
      <div class="sec"><h3>Still with us today</h3>${e.legacy ? paras(e.legacy) : placeholder(e.legacyPrompt)}</div>
      ${notesHTML('era', e.id)}
      <div class="sec"><h3>In this era</h3><div class="hc-evs">${evs.map((ev) => evButton(ev)).join('')}</div></div>
      ${eraNav()}
      ${sources()}`;
  }
  const evButton = (ev) => { const k = kindOf(ev); return `<button data-ev="${ev.id}"><span class="pdot" style="background:${k.color}">${esc(k.glyph)}</span><b>${esc(ev.title)}</b><small>${esc(yearText(ev))} · ${esc(k.label)}</small></button>`; };
  function eraNav() {
    const i = E.eras.indexOf(era);
    const p = E.eras[i - 1], n = E.eras[i + 1];
    return `<div class="sec hc-nav">${p ? `<button class="act" data-era="${p.id}">‹ ${esc(p.title)}</button>` : '<span></span>'}${n ? `<button class="act" data-era="${n.id}">${esc(n.title)} ›</button>` : ''}</div>`;
  }
  /* a city-state pin's card */
  function cityHTML(c) {
    const rec = c.iso3 ? hooks.recOfKey(c.iso3) : null;
    const cityFor = (yr) => (yr < c.from ? `from ${fmtYear(c.from)}` : yr > c.to ? `until ${fmtYear(c.to)}` : '');
    const when = cityFor(year);
    return `${head(`<span class="pdot city">◉</span>${c.sanctuary ? 'Sanctuary' : 'City-state'} · ${esc(E.name)}`, c.name, `${esc(c.greek)} · today ${esc(c.today)}`)}
      <div class="sec"><div class="stats">
        <div class="stat"><div class="k">Ruled by</div><div class="v sm">${esc(c.rule)}</div></div>
        <div class="stat"><div class="k">On its coins</div><div class="v sm">${esc(c.coin)}</div></div>
        <div class="stat wide"><div class="k">Famous for</div><div class="v sm">${esc(c.famous)}</div></div>
        ${c.peopleThen ? `<div class="stat wide"><div class="k">People then</div><div class="v sm">${esc(c.peopleThen)}</div></div>` : ''}
      </div>${when ? `<p class="note">On the map ${esc(when)}.</p>` : ''}</div>
      <div class="sec"><h3>The story</h3>${paras(c.note)}</div>
      ${rec && !rec.stub ? `<div class="sec"><h3>Today</h3><div class="tn-chips"><button data-iso="${esc(c.iso3)}">${flagHTML(rec)}<span>${esc(rec.name)}</span><em>open</em></button></div></div>` : ''}
      ${notesHTML('city', c.id)}
      <div class="sec hc-acts"><button class="act" data-act="era">‹ Back to ${esc(era.title)}</button><button class="act" data-act="fly">Fly there</button></div>
      ${sources()}`;
  }
  /* a myth pin's card */
  function mythHTML(m) {
    const stamps = (m.stamps || []).map((st) => { const v = VERDICT[st.verdict]; return v ? `<div class="stamp ${v.cls}"><b>${esc(v.label)}</b><p>${esc(st.text)}</p></div>` : ''; }).join('');
    return `${head(`<span class="pdot" style="background:${KINDS.myth.color}">${KINDS.myth.glyph}</span>Gods and heroes · Myth`, m.title, esc(m.where))}
      <div class="sec"><div class="stats">
        <div class="stat"><div class="k">Set in</div><div class="v sm">${esc(m.setIn)}</div></div>
        <div class="stat"><div class="k">First told</div><div class="v sm">${esc(m.firstTold)}</div></div>
      </div></div>
      ${stamps ? `<div class="sec stamps">${stamps}</div>` : ''}
      ${m.gods ? `<div class="sec"><h3>The twelve</h3><div class="fighters">${m.gods.map((g) => `<div><b>${esc(g.name)}</b><span>${esc(g.kit)}</span></div>`).join('')}</div></div>` : ''}
      <div class="sec"><h3>The story</h3>${paras(m.note)}</div>
      ${notesHTML('myth', m.id)}
      <div class="sec hc-acts"><button class="act" data-act="era">‹ Back to ${esc(era.title)}</button><button class="act" data-act="fly">Fly there</button></div>
      ${sources()}`;
  }
  /* a flag's card: how that country left the empire */
  function flagHTMLCard(f) {
    const rec = hooks.recOfKey(f.iso3);
    const gone = year - f.year;
    return `${head(`<span class="pdot" style="background:${KINDS.flag.color};color:#3a2400">${KINDS.flag.glyph}</span>Independence · ${esc(E.name)}`, f.name, `British rule ended in ${f.year}`)}
      <div class="sec"><div class="hc-flag"><img src="${flagSrc(f.iso2)}" alt="Flag of ${esc(f.name)} today"><div><b>${f.year}</b><span>${gone > 0 ? `${gone} year${gone === 1 ? '' : 's'} before ${esc(fmtYear(year))}` : 'this year'}</span></div></div></div>
      <div class="sec"><h3>How it happened</h3>${paras(f.how)}<p class="note">This is today's flag. It may not be the one raised that day.</p></div>
      ${rec && !rec.stub ? `<div class="sec"><h3>Today</h3><div class="tn-chips"><button data-iso="${esc(f.iso3)}">${flagHTML(rec)}<span>${esc(rec.name)}</span><em>open</em></button></div></div>` : ''}
      ${notesHTML('flag', f.iso3.toLowerCase())}
      <div class="sec hc-acts"><button class="act" data-act="era">‹ Back to ${esc(era.title)}</button><button class="act" data-act="fly">Fly there</button></div>
      ${sources()}`;
  }
  function eventHTML(ev) {
    if (ev.kind === 'flag') return flagHTMLCard(ev);
    if (ev.kind === 'city') return cityHTML(ev);
    if (ev.kind === 'myth') return mythHTML(ev);
    const k = kindOf(ev);
    const v = ev.myth && VERDICT[ev.myth.verdict];
    const list = E.events.filter((x) => x.era === ev.era).sort((a, b) => a.year - b.year);
    const i = list.indexOf(ev);
    return `${head(`<span class="pdot" style="background:${k.color}">${esc(k.glyph)}</span>${esc(k.label)} · ${esc(era.title)}`, ev.title, `${esc(yearText(ev))}${ev.years ? ` · lived ${esc(fmtSpan(ev.years[0], ev.years[1]))}` : ''} · ${esc(ev.where)}`)}
      <div class="sec"><div class="fact">${esc(ev.fact)}</div></div>
      ${v ? `<div class="sec"><div class="stamp ${v.cls}"><b>Myth or fact? ${esc(v.label)}</b><p>${esc(ev.myth.text)}</p></div></div>` : ''}
      ${ev.fighters ? `<div class="sec"><h3>The fighters</h3><div class="fighters">${ev.fighters.map((f) => `<div><b>${esc(f.name)}</b><span>${esc(f.kit)}</span></div>`).join('')}</div></div>` : ''}
      <div class="sec"><h3>The story</h3>${ev.note ? paras(ev.note) : placeholder(ev.prompt)}</div>
      ${notesHTML('event', ev.id)}
      <div class="sec hc-acts">
        <button class="act" data-act="era">‹ Back to ${esc(era.title)}</button>
        ${ev.place ? `<button class="act" data-act="place">Open the ${esc(ev.place[0].toUpperCase() + ev.place.slice(1))} card</button>` : ''}
        <button class="act" data-act="fly">Fly there</button>
      </div>
      <div class="sec hc-nav">${list[i - 1] ? `<button class="act" data-ev="${list[i - 1].id}">‹ ${esc(list[i - 1].title)}</button>` : '<span></span>'}${list[i + 1] ? `<button class="act" data-ev="${list[i + 1].id}">${esc(list[i + 1].title)} ›</button>` : ''}</div>
      <div class="sec hc-tn"></div>
      ${sources()}`;
  }
  function sources() {
    return `<div class="sec src"><details><summary>How do we know? Sources</summary>
      <p>Borders: <a href="https://github.com/Seshat-Global-History-Databank/cliopatria" target="_blank" rel="noopener">Cliopatria</a>, Seshat Global History Databank (CC BY 4.0). ${E.sources ? 'It is one careful version of history: borders far from the coast were often claims on paper, not real control.' : 'It is one careful version of history: ancient borders are often guesses, and today\'s coastlines are drawn instead of ancient ones.'}</p>${(E.sources || []).map((t) => `<p>${esc(t)}</p>`).join('')}
      <p>Then and now: we measure how much of each of today's countries the border covers, then widen every share by ±${Math.round(era.margin * 100)}% for this era, because the border itself is uncertain. Today's population is live from the World Bank.</p>${E.myths ? '<p>Myth places: where ancient writers set the stories. Many, like Odysseus\' route, are guesses that readers have argued about since ancient times.</p>' : ''}${art()?.credit ? `<p>${art().credit}</p>` : ''}</details></div>`;
  }

  /* the parts of the card that change with the year: the "now" box and Then and now */
  function renderNow() {
    if (!E) return;
    const now = card.querySelector('.hc-now');
    const tn = card.querySelector('.hc-tn');
    const T = thenAndNow();
    if (now) {
      const rulers = rulersAt(E.rulers, year);
      const caps = E.capitals.filter((c) => c.from <= year && year <= c.to);
      const names = T.snap ? [...new Set(T.snap.shapes.map((i) => borders.shapes[i].name))] : [];
      now.classList.remove('loading');
      const br = art()?.branch;
      now.innerHTML = `<div class="hc-year">${br ? br() : ''}<span>${esc(fmtYear(year))}</span>${br ? br(true) : ''}</div>
        <div class="stats">
          <div class="stat"><div class="k">${esc(E.labels?.rulers || 'Ruled by')}</div><div class="v sm">${rulers.length ? rulers.map((r) => `${esc(r.name)}${r.side ? ` <em>(${r.side === 'west' ? 'West' : 'East'})</em>` : ''}`).join('<br>') : '–'}</div></div>
          <div class="stat"><div class="k">${esc(E.labels?.capitals || 'Capital')}</div><div class="v sm">${caps.length ? caps.map((c) => `${esc(c.name)}${c.side ? ` <em>(${c.side === 'west' ? 'West' : 'East'})</em>` : ''}`).join('<br>') : '–'}</div></div>
          <div class="stat"><div class="k">Land</div><div class="v sm">${T.snap ? esc(areaText(T.snap.area, era.margin)) : T.loading ? 'Loading…' : '–'}</div></div>
          ${era.peopleThen ? `<div class="stat"><div class="k">People then</div><div class="v sm">about ${esc(fmtPeople(era.peopleThen[0]).replace(' million', ''))}–${esc(fmtPeople(era.peopleThen[1]))} <em>(historians disagree)</em></div></div>` : ''}
        </div>
        ${E.legend ? `<ul class="hc-legend histlegend-in">${T.snap ? legendRows() : ''}</ul>` : names.length ? `<div class="hc-names">${names.map((n) => `<span>${esc(n)}</span>`).join('')}</div>` : ''}
        ${T.gap ? `<p class="note">${esc(E.gapNote ? E.gapNote(year) : year >= 1204 && year <= 1261 ? 'Crusaders hold Constantinople (1204–1261). The Roman successor states are not drawn.' : 'No border drawn for this year.')}</p>` : ''}`;
    }
    if (tn) tn.innerHTML = tnHTML(T);
  }
  function tnHTML(T) {
    const h = `<h3>Then and now <small>${esc(fmtYear(year))}</small></h3>`;
    if (T.loading) return `${h}<p class="note">Loading borders…</p>`;
    if (T.error) return `${h}<p class="note">The border data could not be loaded (${esc(T.error)}).</p>`;
    if (T.gap || !T.ranges.length) return `${h}<p class="note">No border to compare for this year.</p>`;
    const many = T.ranges.length > 14 && !showAll;
    const list = many ? T.ranges.slice(0, 14) : T.ranges;
    const people = T.people
      ? `Between <b>${esc(fmtPeople(rough(T.people.low)))}</b> and <b>${esc(fmtPeople(rough(T.people.high)))}</b> people live on this land today.`
      : 'Today\'s population is unavailable right now.';
    const where = T.mostly
      ? `It lies over <b>${T.mostly}</b> of today's countries${T.partly ? ` (more than half of each), plus parts of <b>${T.partly}</b> more` : ''}.`
      : `It covers parts of <b>${T.partly}</b> of today's countries.`;
    return `${h}<p class="tn-sum">${where} ${people}</p>
      <div class="tn-chips">${list.map((r) => {
        const rec = T.recOf(r.id);
        return `<button data-iso="${esc(r.id)}"${rec && !rec.stub ? '' : ' disabled'} title="${esc(rec?.name || r.id)}: ${esc(fmtShare(r.low, r.high))} of its land">${rec && !rec.stub ? flagHTML(rec) : ''}<span>${esc(rec?.name || r.id)}</span><em>${esc(fmtShare(r.low, r.high))}</em></button>`;
      }).join('')}${many ? `<button class="more" data-act="more">+${T.ranges.length - 14} more</button>` : ''}</div>
      <p class="note">Ranges, not exact numbers: an old border can be off by a lot. Click a country to see it today.</p>`;
  }

  card.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !E) return;
    const act = b.dataset.act;
    if (act === 'close') close();
    else if (act === 'clearnote') {
      const ta = card.querySelector('textarea[data-note]');
      if (ta) { ta.value = ''; saveNote(ta); ta.focus(); }
    }
    else if (b.dataset.ev) openEvent(b.dataset.ev);
    else if (b.dataset.era) goEra(b.dataset.era);
    else if (act === 'era') backToEra();
    else if (act === 'fly' && active) globe.flyToLL(active.ll, zoomFor(active), 1000);
    else if (act === 'place' && active?.place) { const id = active.place; close({ reset: false }); hooks.openPlace(id); }
    else if (act === 'more') { showAll = true; renderNow(); }
    else if (b.dataset.iso) { const rec = hooks.recOfKey(b.dataset.iso); if (rec && !rec.stub) { close({ reset: false }); hooks.openCountry(rec); } }
  });

  /* Japan's tall header picture scrolls away and only its title stays: the close button moves down with it */
  card.addEventListener('scroll', () => card.classList.toggle('scrolled', card.scrollTop > 60), { passive: true });

  let noteTimer = null;
  function saveNote(ta) {
    clearTimeout(noteTimer);
    const ok = writeNote(ta.dataset.note, ta.value);
    const box = ta.closest('.hc-mine');
    box.querySelector('.hn-state').textContent = !ok ? 'Could not save: this browser blocks storage' : ta.value.trim() ? 'Saved in this browser' : 'Saved in this browser as you type';
    box.querySelector('[data-act=clearnote]').hidden = !ta.value.trim();
  }
  card.addEventListener('input', (e) => {
    const ta = e.target.closest('textarea[data-note]');
    if (!ta) return;
    ta.closest('.hc-mine').querySelector('.hn-state').textContent = 'Saving…';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => saveNote(ta), 400);
  });
  card.addEventListener('focusout', (e) => { const ta = e.target.closest?.('textarea[data-note]'); if (ta) saveNote(ta); });

  /* ---------- a modern country clicked on the globe while in History mode ---------- */
  function pickCountry(f) {
    picked = f || null;
    renderPick();
    globe.redraw();
  }
  /* countries with foreign troops inside but another government in charge (Indochina, 1941-44) */
  const hostedNow = (key) => !!E?.hosted && year >= E.hosted.from && year <= E.hosted.to && E.hosted.iso.includes(key);
  function renderPick() {
    if (!picked || !E) { pickEl.hidden = true; return; }
    const rec = picked.rec;
    const key = picked.id || picked.properties.name;
    const share = shown?.cover?.[key] || 0;
    const r = coverRanges({ [key]: share }, era.margin, era.fixed || {})[0];
    const name = rec?.name || picked.properties.name;
    const text = hostedNow(key) ? `In <b>${esc(fmtYear(year))}</b>, today's <b>${esc(name)}</b> ${esc(E.hosted.text)}.` : r && r.high >= 0.03 && share > 0
      ? `In <b>${esc(fmtYear(year))}</b>, ${r.low >= 0.95 ? 'all' : `about <b>${esc(fmtShare(r.low, r.high))}</b>`} of today's <b>${esc(name)}</b> was ${esc(E.labels?.inside || (E.name === 'Rome' ? 'Roman' : `part of ${E.name}`))}.`
      : `In <b>${esc(fmtYear(year))}</b>, today's <b>${esc(name)}</b> was ${esc(E.labels?.outside || `outside ${E.name === 'Rome' ? 'Roman rule' : E.name}`)}.`;
    pickEl.innerHTML = `${rec && !rec.stub ? flagHTML(rec) : ''}<span>${text}</span>${rec && !rec.stub ? `<button data-act="open">Open ${esc(name)} today</button>` : ''}<button class="x" data-act="x" aria-label="Close">×</button>`;
    pickEl.hidden = false;
  }
  pickEl.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'x') pickCountry(null);
    else if (b.dataset.act === 'open' && picked?.rec) { const rec = picked.rec; close({ reset: false }); hooks.openCountry(rec); }
  });
  function hoverCountry(f, xy) {
    if (!f) { hooks.tip(null); return; }
    const ll = clansNow() && proj?.invert(xy);
    const prov = ll && provinces.find((p) => d3.geoContains(p.f, ll));
    if (prov) {
      const c = clanOf(prov.id);
      hooks.tip(`<div class="row"><span class="pdot" style="background:${c.color}"></span><div><b>${esc(prov.name)}</b></div></div><div class="s">${esc(fmtYear(year))}: ${esc(c.name)}${c.lead ? ` (${esc(c.lead)})` : ''}</div>`, xy);
      return;
    }
    const key = f.id || f.properties.name;
    const share = shown?.cover?.[key] || 0;
    const r = share ? coverRanges({ [key]: share }, era.margin, era.fixed || {})[0] : null;
    const name = f.rec?.name || f.properties.name;
    hooks.tip(`<div class="row">${f.rec && !f.rec.stub ? flagHTML(f.rec) : ''}<div><b>${esc(name)}</b></div></div><div class="s">${hostedNow(key) ? `In ${esc(fmtYear(year))}: ${esc(E.hosted.text)}` : r && r.high >= 0.03 ? `In ${esc(fmtYear(year))}: ${esc(fmtShare(r.low, r.high))} ${esc(E.labels?.inside || (E.name === 'Rome' ? 'Roman' : E.name))}` : `${E.labels?.outside ? `In ${esc(fmtYear(year))}: ${esc(E.labels.outside)}` : `Outside the empire in ${esc(fmtYear(year))}`}`}</div><div class="go">Click for then and now</div>`, xy);
  }

  /* ---------- drawing on the globe ---------- */
  const sideColor = (side) => (side === 'east' ? E.east : side === 'west' ? E.west : E.color);
  const colorOf = (s) => E.shapeColors?.[s.name] || sideColor(s.side);
  function drawSnap(env, snap, alpha) {
    if (!snap || alpha <= 0.01) return;
    const { ctx, path } = env;
    for (const i of snap.shapes) {
      const s = borders.shapes[i];
      if (clansNow() && s.name === E.clans.replaces) continue;   // drawn province by province instead
      const col = colorOf(s);
      ctx.beginPath(); path(s.geometry);
      ctx.globalAlpha = 0.5 * alpha; ctx.fillStyle = col; ctx.fill();
      /* a soft edge (wide faint strokes) says "approximately here", then a thin line */
      ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.16 * alpha; ctx.strokeStyle = col; ctx.lineWidth = 10; ctx.stroke();
      ctx.globalAlpha = 0.22 * alpha; ctx.lineWidth = 5; ctx.stroke();
      ctx.globalAlpha = 0.85 * alpha; ctx.strokeStyle = '#ffe9d6'; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const FADE = 380;
  const layer = {
    under(env) {
      if (!E || !borders) return;
      const k = reduce ? 1 : clamp((performance.now() - fadeAt) / FADE, 0, 1);
      dimWorld(env);
      if (k < 1 && fadeFrom) drawSnap(env, fadeFrom, 1 - k);
      drawSnap(env, shown, k);
      if (clansNow()) drawClans(env);
      const { ctx, path } = env;
      if (picked) {
        ctx.beginPath(); path(picked);
        ctx.setLineDash([6, 4]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.2; ctx.stroke(); ctx.setLineDash([]);
      }
      /* the active event's routes: dashed lines that march along (myth routes are dotted: they are guesses) */
      for (const r of routesOf(active)) drawRoute(env, r, active.kind === 'myth' ? '#f1d488' : '#ffd25c', active.kind === 'myth');
      /* a march that grows as the slider moves (Alexander): the part done by this year, and a dot where he is */
      for (const ev of E.events) {
        if (!ev.grow || ev === active || ev.era !== era.id || year < ev.grow[0] || year > ev.grow[1]) continue;
        const r = routesOf(ev)[0];
        const f = (year - ev.grow[0]) / (ev.grow[1] - ev.grow[0] || 1);
        const n = Math.max(2, Math.round(1 + f * (r.length - 1)));
        drawRoute(env, r.slice(0, n), '#ffd25c', false);
        const [la, lo] = r[n - 1];
        if (env.facing([lo, la])) {
          const [x, y] = env.projection([lo, la]);
          ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fillStyle = '#ffd25c'; ctx.fill(); ctx.strokeStyle = '#3a2400'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
    },
    over(env) {
      if (!E) return;
      const { ctx, projection, facing, W, H, cx, cy, r } = env;
      hits = [];
      drawFlags(env);
      drawPins(env);
      drawDoors(env);
      /* the part of the screen not under the card and the bar */
      const view = W > 760 ? { x0: 0, y0: 0, x1: W - 440, y1: H - 100 } : { x0: 0, y0: 90, x1: W, y1: H - Math.min(H * 0.46, 520) - 160 };
      /* event markers of this era (the open one is bigger, with its name) */
      const t = performance.now() / 1000;
      const boxes = [];
      /* the open and hovered events go first, so their names win any overlap */
      const order = E.events.filter((ev) => ev.era === era.id).sort((a, b) => (b === active) - (a === active) || (b === hoverItem?.ev) - (a === hoverItem?.ev));
      for (const ev of order) {
        if (closedNow() && ev.id === E.doors.event) continue;   // the four gates stand for it
        const k = kindOf(ev);
        const ll = [ev.ll[1], ev.ll[0]];
        const on = ev === active, hov = ev === hoverItem?.ev;
        const [px, py] = facing(ll) ? projection(ll) : [NaN, NaN];
        const inView = px >= view.x0 && px <= view.x1 && py >= view.y0 && py <= view.y1;
        if (!inView) {
          /* "meanwhile elsewhere" out of sight: an arrow at the edge of the view pointing to it */
          if (ev.aside) {
            let dx, dy;
            if (Number.isFinite(px)) { dx = px - cx; dy = py - cy; } else {
              const [lam, phi] = d3.geoRotation(projection.rotate())(ll).map((d) => (d * Math.PI) / 180);
              dx = Math.cos(phi) * Math.sin(lam); dy = -Math.sin(phi);
            }
            const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
            const reach = Math.min(r + 22, Math.hypot(view.x1 - view.x0, view.y1 - view.y0));
            const ex = clamp(cx + dx * reach, view.x0 + 30, view.x1 - 30), ey = clamp(cy + dy * reach, view.y0 + 30, view.y1 - 30);
            drawArrow(ctx, ex, ey, Math.atan2(dy, dx), k.color, ev.title.replace('Meanwhile: ', ''), t);
            hits.push({ ev, x: ex, y: ey, r: 20 });
          }
          continue;
        }
        /* two events in the same spot (Rome is busy): nudge the later one aside so both can be clicked */
        let x = px, y = py;
        for (let tries = 0; tries < 6 && hits.some((h) => Math.hypot(h.x - x, h.y - y) < 17); tries++) { const a = -Math.PI / 4 + tries * 1.1; x = px + Math.cos(a) * 19; y = py + Math.sin(a) * 19; }
        if (x !== px || y !== py) { ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2; ctx.stroke(); }
        const rr = on ? 12 : hov ? 10.5 : 8.5;
        if (ev.aside && !reduce) {
          const p = (t % 1.6) / 1.6;
          ctx.beginPath(); ctx.arc(x, y, rr + p * 16, 0, Math.PI * 2);
          ctx.strokeStyle = k.color; ctx.globalAlpha = 1 - p; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
        }
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 6;
        ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fillStyle = k.color; ctx.fill(); ctx.restore();
        ctx.lineWidth = on ? 2.5 : 1.8; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(rr * 1.1)}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(k.glyph, x, y + 0.5); ctx.textBaseline = 'alphabetic';
        if (on || hov || (env.scale >= 3.5 && !clansNow())) {
          ctx.font = `700 ${on ? 14 : 12.5}px Inter, sans-serif`;
          const b = { x0: x - rr, y0: y - 10, x1: x + rr + 10 + ctx.measureText(ev.title).width, y1: y + 10 };
          if (on || hov || !boxes.some((o) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1)) { label(ctx, ev.title, x + rr + 6, y + 4.5, on ? 14 : 12.5); boxes.push(b); }
        }
        hits.push({ ev, x, y, r: rr + 5 });
      }
      if (clansNow()) drawClanNames(env, view, boxes);
      if (E.stateNames) drawStateNames(env, view, boxes);
      /* capitals of this year: a small gold star (Greece shows its cities as coin pins instead) */
      for (const c of E.cities ? [] : E.capitals) {
        if (c.from > year || year > c.to) continue;
        const ll = [c.ll[1], c.ll[0]];
        if (!facing(ll)) continue;
        const [x, y] = projection(ll);
        if (hits.some((h) => Math.hypot(h.x - x, h.y - y) < h.r)) continue; // an event marker sits on it
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, kk = i % 2 ? 3 : 7.5; ctx.lineTo(x + Math.cos(a) * kk, y + Math.sin(a) * kk); }
        ctx.closePath(); ctx.fillStyle = '#ffd25c'; ctx.fill(); ctx.strokeStyle = '#5a3a00'; ctx.lineWidth = 1; ctx.stroke();
        if (env.scale > 2.2 && !clansNow()) {
          ctx.font = '700 12px Inter, sans-serif';
          const b = { x0: x - 8, y0: y - 10, x1: x + 14 + ctx.measureText(c.name).width, y1: y + 10 };
          if (!boxes.some((o) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1)) { label(ctx, c.name, x + 10, y + 4, 12); boxes.push(b); }
        }
      }
    },
    hit(x, y) {
      let best = null, bd = Infinity;
      for (const h of hits) { const d = Math.hypot(x - h.x, y - h.y); if (d <= h.r && d < bd) { bd = d; best = h; } }
      return best;
    },
    hover(h, xy) {
      if ((h?.ev || null) !== (hoverItem?.ev || null)) { hoverItem = h; globe.redraw(); }
      if (h) {
        const k = kindOf(h.ev), it = h.ev;
        if (h.door) { hooks.tip(`<div class="row"><span class="pdot" style="background:#c8321f">⛩</span><div><b>${esc(h.door.name)}</b></div></div><div class="s">Open to ${esc(h.door.who)}</div><div class="go">Click for the four doors</div>`, xy); return; }
        if (it.kind === 'flag') { hooks.tip(`<div class="row"><img class="fl img" src="${flagSrc(it.iso2)}" alt=""><div><b>${esc(it.name)}</b></div></div><div class="s">British rule ended in ${it.year}</div><div class="go">Click for how it happened</div>`, xy); return; }
        const sub = it.kind === 'city' ? `${it.sanctuary ? 'Sanctuary' : 'City-state'} · today ${it.today}` : it.kind === 'myth' ? `Myth · ${it.where}` : `${yearText(it)} · ${it.where}`;
        hooks.tip(`<div class="row"><span class="pdot${it.kind === 'city' ? ' city' : ''}" style="background:${k.color}">${esc(it.sym || k.glyph)}</span><div><b>${esc(it.title || it.name)}</b></div></div><div class="s">${esc(sub)}</div><div class="go">Click for the story</div>`, xy);
      }
    },
    click(h) { stopPlay(); openEvent(h.ev.id); },
    busy() {
      if (!E) return false;
      if (!reduce && performance.now() - fadeAt < FADE + 30) return true;
      if (dark !== +closedNow()) return true;
      if (clansNow() && !reduce && provinces.some((p) => p.was !== null && performance.now() - p.at < CLAN_FADE + 30)) return true;
      if (routesOf(active).length && !reduce) return true;
      return !reduce && E.events.some((ev) => ev.aside && ev.era === era.id);
    },
  };
  function drawRoute(env, pts, color, dotted) {
    const { ctx, path } = env;
    ctx.beginPath(); path({ type: 'LineString', coordinates: pts.map(([la, lo]) => [lo, la]) });
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(16,26,34,0.55)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.setLineDash(dotted ? [2, 8] : [10, 8]); ctx.lineDashOffset = reduce ? 0 : -(performance.now() / 40) % (dotted ? 10 : 18);
    ctx.strokeStyle = color; ctx.lineWidth = dotted ? 3.5 : 3; ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.lineCap = 'butt';
  }
  /* Greece: city-state coins (with the Peloponnesian War sides as ring colours) and, if switched on, gold myth stars */
  const SIDE = { athens: '#3d8be0', sparta: '#d64a3a' };
  function drawPins(env) {
    const { ctx, projection, facing, W, H } = env;
    const view = W > 760 ? { x0: 0, y0: 0, x1: W - 440, y1: H - 100 } : { x0: 0, y0: 90, x1: W, y1: H - Math.min(H * 0.46, 520) - 160 };
    const at = (ll) => { const p = [ll[1], ll[0]]; if (!facing(p)) return null; const [x, y] = projection(p); return x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1 ? [x, y] : null; };
    const war = year >= -431 && year <= -404;
    const names = env.scale >= 3;
    const pinBoxes = [];
    for (const c of E.cities || []) {
      if (year < c.from || year > c.to) continue;
      const p = at(c.ll); if (!p) continue;
      const [x, y] = p, on = c === active, hov = c === hoverItem?.ev, rr = on ? 13 : hov ? 12 : 10.5;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 5;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fillStyle = '#eef2f6'; ctx.fill(); ctx.restore();
      ctx.lineWidth = on ? 3 : 2.2; ctx.strokeStyle = (war && SIDE[c.side]) || (c.sanctuary ? '#c9a227' : '#8fa3b6');
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#26323f'; ctx.font = `700 ${Math.round(rr * 1.05)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",Inter,sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(c.sym, x, y + 1); ctx.textBaseline = 'alphabetic';
      if (on || hov || names) {
        ctx.font = `700 ${on ? 14 : 12.5}px Inter, sans-serif`;
        const bx = { x0: x - rr, y0: y - 10, x1: x + rr + 8 + ctx.measureText(c.name).width, y1: y + 10 };
        if (on || hov || !pinBoxes.some((o) => bx.x0 < o.x1 && o.x0 < bx.x1 && bx.y0 < o.y1 && o.y0 < bx.y1)) { label(ctx, c.name, x + rr + 5, y + 4.5, on ? 14 : 12.5); pinBoxes.push(bx); }
      }
      hits.push({ ev: c, x, y, r: rr + 4 });
    }
    if (!mythsOn) return;
    for (const m of E.myths || []) {
      const p = at(m.ll); if (!p) continue;
      let [x, y] = p;
      for (let tries = 0; tries < 6 && hits.some((h) => Math.hypot(h.x - x, h.y - y) < 18); tries++) { const a = Math.PI / 4 + tries * 1.1; x = p[0] + Math.cos(a) * 21; y = p[1] + Math.sin(a) * 21; }
      const on = m === active, hov = m === hoverItem?.ev, k = (on ? 1.35 : hov ? 1.2 : 1) * clamp(env.scale / 4, 0.6, 1);
      ctx.beginPath(); ctx.arc(x, y, 13 * k, 0, Math.PI * 2); ctx.fillStyle = 'rgba(232,195,90,0.22)'; ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, kk = (i % 2 ? 3.8 : 9) * k; ctx.lineTo(x + Math.cos(a) * kk, y + Math.sin(a) * kk); }
      ctx.closePath(); ctx.fillStyle = '#f1d488'; ctx.fill(); ctx.strokeStyle = '#6b4c0c'; ctx.lineWidth = 1; ctx.stroke();
      if (on || hov) { ctx.font = `700 ${on ? 14 : 12.5}px Cinzel, serif`; ctx.textAlign = 'left'; ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(8,24,36,0.88)'; ctx.strokeText(m.title, x + 13 * k, y + 4.5); ctx.fillStyle = '#f6e3a8'; ctx.fillText(m.title, x + 13 * k, y + 4.5); }
      hits.push({ ev: m, x, y, r: 13 * k });
    }
  }
  /* Britain: a flag goes up on each country from the year it left. New ones are bigger, with a gold edge. Where
     flags would cover each other (the Caribbean, the Gulf), the older one shrinks to a dot until you zoom in. */
  const flagImgs = new Map();
  function flagImg(iso2) {
    let im = flagImgs.get(iso2);
    if (!im) { im = new Image(); im.onload = () => globe.redraw(); im.src = flagSrc(iso2); flagImgs.set(iso2, im); }
    return im.complete && im.naturalWidth ? im : null;
  }
  function drawFlags(env) {
    if (!E.flags || !flagsOn) return;
    const { ctx, projection, facing } = env;
    const boxes = [];
    const up = E.flags.filter((f) => f.year <= year).sort((a, b) => (b === active) - (a === active) || (b === hoverItem?.ev) - (a === hoverItem?.ev) || b.year - a.year);
    for (const f of up) {
      const p = [f.ll[1], f.ll[0]];
      if (!facing(p)) continue;
      const [x, y] = projection(p);
      if (x < -40 || y < -40 || x > env.W + 40 || y > env.H + 40) continue;
      const big = year - f.year <= 5 || f === active || f === hoverItem?.ev;
      const w = big ? 30 : 21, h = w * 0.72, top = y - h - 8;
      const b = { x0: x - 2, y0: top - 2, x1: x + w + 2, y1: y };
      const im = flagImg(f.iso2);
      if (!im || boxes.some((o) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1)) {
        ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = big ? '#ffd25c' : '#fff'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = '#101a22'; ctx.stroke();
        hits.push({ ev: f, x, y, r: 7 });
        continue;
      }
      boxes.push(b);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 5;
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, top, 2, y - top);
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.drawImage(im, x, top, w, h); ctx.restore();
      ctx.lineWidth = big ? 2 : 1; ctx.strokeStyle = big ? '#ffd25c' : 'rgba(255,255,255,0.8)'; ctx.strokeRect(x, top, w, h);
      hits.push({ ev: f, x: x + w / 2, y: top + h / 2, r: w * 0.55 });
    }
  }
  /* Japan: while the country is closed the whole globe darkens (Japan itself is drawn on top of the dark) */
  function dimWorld(env) {
    const now = performance.now(), want = +closedNow();
    const step = reduce ? 1 : Math.min(now - darkAt, 50) / 700;
    darkAt = now;
    dark = dark < want ? Math.min(want, dark + step) : Math.max(want, dark - step);
    if (!dark) return;
    const { ctx, cx, cy, r } = env;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(3,7,16,${(0.74 * dark).toFixed(3)})`; ctx.fill();
  }
  /* the four places where outsiders could still trade: a glowing gate, its name, and a line towards who came */
  function drawDoors(env) {
    if (!E.doors || !dark) return;
    const { ctx, projection, facing, path, W } = env;
    const doorEvent = E.events.find((x) => x.id === E.doors.event);
    ctx.save();
    ctx.globalAlpha = dark;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const names = env.scale >= 3;
    for (const d of E.doors.list) {
      const p = [d.ll[1], d.ll[0]];
      if (!facing(p)) continue;
      const [x, y] = projection(p);
      ctx.beginPath(); path({ type: 'LineString', coordinates: [p, [d.out[1], d.out[0]]] });
      ctx.setLineDash([3, 7]); ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffd98a'; ctx.stroke(); ctx.setLineDash([]);
      const glow = ctx.createRadialGradient(x, y, 2, x, y, 46);
      glow.addColorStop(0, 'rgba(255,214,130,0.85)'); glow.addColorStop(0.35, 'rgba(255,170,70,0.35)'); glow.addColorStop(1, 'rgba(255,150,50,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, 46, 0, Math.PI * 2); ctx.fill();
      for (const [w, col] of [[6, '#3b0a06'], [3, '#ee4b33']]) {   // a dark edge, then the red gate
        ctx.lineWidth = w; ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(x - 7, y + 10); ctx.lineTo(x - 6, y - 7);
        ctx.moveTo(x + 7, y + 10); ctx.lineTo(x + 6, y - 7);
        ctx.moveTo(x - 12, y - 9); ctx.quadraticCurveTo(x, y - 6, x + 12, y - 9);
        ctx.moveTo(x - 8, y - 2); ctx.lineTo(x + 8, y - 2);
        ctx.stroke();
      }
      if (names) {
        const left = d.side === 'left', tx = left ? x - 20 : x + 20, ty = y + d.dy;
        ctx.textAlign = left ? 'right' : 'left';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(3,8,18,0.95)';
        ctx.font = '700 15px "Shippori Mincho", serif'; ctx.strokeText(d.name, tx, ty); ctx.fillStyle = '#ffe2a8'; ctx.fillText(d.name, tx, ty);
        if (W > 760) { ctx.font = '500 12px Inter, sans-serif'; ctx.strokeText(d.who, tx, ty + 15); ctx.fillStyle = '#e6edf5'; ctx.fillText(d.who, tx, ty + 15); }
      }
      if (doorEvent) hits.push({ ev: doorEvent, door: d, x, y, r: 15 });
    }
    ctx.restore();
  }
  const CLAN_FADE = 650;
  /** Provinces in their clan's colour, thin lines between provinces, and a strong line where two clans meet. */
  function drawClans(env) {
    const { ctx, path } = env, now = performance.now();
    proj = env.projection;
    ctx.save();
    ctx.lineJoin = 'round';
    for (const p of provinces) {
      const k = reduce || p.was === null ? 1 : clamp((now - p.at) / CLAN_FADE, 0, 1);
      ctx.beginPath(); path(p.f);
      ctx.fillStyle = k < 1 ? d3.interpolateRgb(clanOf(p.was).color, clanOf(p.id).color)(k) : clanOf(p.id).color;
      ctx.globalAlpha = p.id ? 0.86 : 0.7; ctx.fill();
      ctx.globalAlpha = 0.35; ctx.strokeStyle = '#1a1206'; ctx.lineWidth = 0.8; ctx.stroke();
      if (k < 1) { ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke(); }   // just changed hands
    }
    ctx.restore();
  }
  /** Each clan's name, once, on the province nearest the middle of its largest block of land. */
  function drawClanNames(env, view, boxes) {
    const { ctx, projection, facing } = env;
    const groups = d3.group(provinces.filter((p) => p.id && facing(p.c)), (p) => p.id);
    const rows = [...groups].map(([id, list]) => ({ id, list, area: d3.sum(list, (p) => p.area) })).sort((a, b) => !!clanOf(b.id).first - !!clanOf(a.id).first || b.area - a.area);
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const { id, list, area } of rows) {
      const mid = [d3.sum(list, (p) => p.c[0] * p.area) / area, d3.sum(list, (p) => p.c[1] * p.area) / area];
      const near = [...list].sort((a, b) => d3.geoDistance(a.c, mid) - d3.geoDistance(b.c, mid));
      const size = clamp(11 + Math.sqrt(area) * 260 * env.scale / 6 / 2.6, 12, 25);
      ctx.font = `800 ${size.toFixed(1)}px "Shippori Mincho", serif`;
      const w = ctx.measureText(clanOf(id).name).width / 2 + 3, h = size / 2 + 1;
      /* try the middle first, then just beside it, so event pins stay clickable */
      for (const [p, dx, dy] of near.slice(0, 4).flatMap((q) => [[q, 0, 0], [q, 0, -h - 7], [q, 0, h + 9], [q, w + 12, 0], [q, -w - 12, 0], [q, 0, h + 22], [q, 0, -h - 20], ...(clanOf(id).first ? [[q, 0, 46], [q, -14, 58], [q, 16, 70]] : [])])) {
        const [px, py] = projection(p.c), x = px + dx, y = py + dy;
        const b = { x0: x - w, y0: y - h, x1: x + w, y1: y + h };
        if (b.x0 < view.x0 || b.x1 > view.x1 || b.y0 < view.y0 || b.y1 > view.y1) continue;
        if (boxes.some((o) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1)) continue;
        if (hits.some((o) => o.x + o.r > b.x0 && o.x - o.r < b.x1 && o.y + o.r > b.y0 && o.y - o.r < b.y1)) continue;
        if (dy > 40) { ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, b.y0 + 3); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff8e6'; ctx.stroke(); }   // too crowded: a line leads to the name
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,12,4,0.85)'; ctx.strokeText(clanOf(id).name, x, y);
        ctx.fillStyle = '#fff8e6'; ctx.fillText(clanOf(id).name, x, y);
        boxes.push(b);
        break;
      }
    }
    ctx.restore();
  }
  /** The largest single piece of a shape: its middle and its size. Worked out once per shape. */
  const mainPieces = new Map();
  function mainPiece(s) {
    if (!mainPieces.has(s)) {
      const parts = s.geometry.coordinates.map((c) => { const g = { type: 'Polygon', coordinates: c }; return { g, area: d3.geoArea(g) }; });
      const top = parts.reduce((a, b) => (b.area > a.area ? b : a));
      mainPieces.set(s, { area: top.area, c: d3.geoCentroid(top.g) });
    }
    return mainPieces.get(s);
  }
  /** China: every state's name on its land, and the dynasty's name in big letters when there is only one. */
  function drawStateNames(env, view, boxes) {
    if (!shown) return;
    const { ctx, projection, facing } = env, { big, silent } = E.stateNames;
    const main = new Map();
    for (const i of shown.shapes) {
      const s = borders.shapes[i];
      if (silent.includes(s.name)) continue;
      const m = mainPiece(s);
      if (!main.has(s.name) || main.get(s.name).area < m.area) main.set(s.name, m);
    }
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const [name, { area, c }] of [...main].sort((a, b) => b[1].area - a[1].area)) {
      const text = name === big ? E.dynasties.find(([a, b]) => year >= a && year <= b)?.[2] : name;
      const fixed = E.labelAt?.[name]?.find(([a, b]) => year >= a && year <= b);
      const at = fixed ? [fixed[2][1], fixed[2][0]] : c;
      if (!text || !facing(at)) continue;
      const size = clamp(10 + Math.sqrt(area) * 21 * env.scale, 12, name === big ? 38 : 30);
      ctx.font = `800 ${size.toFixed(1)}px ${VIET.test(text) ? 'Georgia, "Noto Serif", "DejaVu Serif"' : '"Shippori Mincho"'}, serif`;
      const w = ctx.measureText(text).width / 2 + 3, h = size / 2 + 1, [px, py] = projection(at);
      /* the middle first, then above, below and beside it, so event pins stay clickable */
      for (const [dx, dy] of [[0, 0], [0, h + 12], [0, -h - 12], [w + 14, 0], [-w - 14, 0], [0, h + 30], [0, -h - 30]]) {
        const x = px + dx, y = py + dy, b = { x0: x - w, y0: y - h, x1: x + w, y1: y + h };
        if (b.x0 < view.x0 || b.x1 > view.x1 || b.y0 < view.y0 || b.y1 > view.y1) continue;
        if (boxes.some((o) => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1)) continue;
        if (hits.some((o) => o.x + o.r > b.x0 && o.x - o.r < b.x1 && o.y + o.r > b.y0 && o.y - o.r < b.y1)) continue;
        ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(20,12,4,0.85)'; ctx.strokeText(text, x, y);
        ctx.fillStyle = '#fff8e6'; ctx.fillText(text, x, y);
        boxes.push(b);
        break;
      }
    }
    ctx.restore();
  }
  function label(ctx, text, x, y, size) {
    ctx.font = `700 ${size}px Inter, sans-serif`; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(8,24,36,0.88)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = '#fff'; ctx.fillText(text, x, y);
  }
  function drawArrow(ctx, x, y, ang, color, text, t) {
    const bob = reduce ? 0 : Math.sin(t * 3) * 3;
    ctx.save();
    ctx.translate(x + Math.cos(ang) * bob, y + Math.sin(ang) * bob); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    ctx.font = '700 12px Inter, sans-serif'; ctx.textAlign = Math.cos(ang) > 0 ? 'right' : 'left';
    const lx = x - Math.cos(ang) * 22, ly = y - Math.sin(ang) * 22 + 4;
    ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(8,24,36,0.88)'; ctx.strokeText(`Meanwhile: ${text}`, lx, ly);
    ctx.fillStyle = '#c9f5d3'; ctx.fillText(`Meanwhile: ${text}`, lx, ly);
    ctx.textAlign = 'left';
  }

  return {
    get active() { return !!E; },
    open, close, toggleList,
    clickCountry: pickCountry,
    hoverCountry,
    /** "#empire:rome@117" or "#empire:rome@-216:cannae" */
    openFromHash(h) {
      const m = /^empire:([a-z]+)(?:@(-?\d+))?(?::([a-z0-9-]+))?$/.exec(h);
      if (!m) return false;
      open(m[1], m[2] != null ? +m[2] : null, m[3] || null);
      return true;
    },
  };
}
