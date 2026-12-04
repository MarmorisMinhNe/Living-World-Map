import { fmtBig, num } from '../lib/util.js';

/*
 * "Did you know?" facts, written from the data we already have, so every country gets some with no hand writing.
 * Each fact has a score for how surprising it is; the panel shows the best few. Plain text: the panel escapes it.
 */
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
const listNames = (names) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const popOf = (r) => r.stats?.pop?.[0] ?? r.population ?? null;

/** Rank of a country by some value, 1 = biggest, among countries that have one. */
function rankBy(all, rec, valueOf) {
  const v = valueOf(rec);
  if (v == null) return null;
  const list = all.filter((r) => !r.stub && valueOf(r) != null);
  return { rank: list.filter((r) => valueOf(r) > v).length + 1, of: list.length };
}
/** The other country whose value is closest. */
function closest(all, rec, valueOf, minRatio = 0.85) {
  const v = valueOf(rec);
  if (!v) return null;
  let best = null, bd = Infinity;
  for (const r of all) {
    if (r === rec || r.stub || !r.un) continue;
    const w = valueOf(r);
    if (!w) continue;
    const d = Math.abs(Math.log(w / v));
    if (d < bd) { bd = d; best = r; }
  }
  return best && Math.exp(-bd) >= minRatio ? best : null;
}

export function funFacts(rec, profile, history, all) {
  if (!rec || rec.stub || !all?.length) return [];
  const facts = [];
  const add = (score, text) => facts.push({ score, text });
  const name = rec.name;
  const c = profile?.country || {};
  const pop = popOf(rec);
  const area = rec.area ?? c.areaKm2;

  /* people */
  const pr = rankBy(all, rec, popOf);
  if (pr && pr.rank <= 30) add(9 - pr.rank / 6, `${name} has the ${pr.rank === 1 ? '' : `${ordinal(pr.rank)} `}largest population in the world: ${fmtBig(pop)} people.`);
  else if (pop) { const twin = closest(all, rec, popOf, 0.9); if (twin) add(5, `${name} has about as many people as ${twin.name} (${fmtBig(pop)}).`); }

  /* neighbours' combined population */
  const nbs = (profile?.neighbours || []).filter((n) => n.known).map((n) => all.find((r) => r.iso3 === n.iso3)).filter(Boolean);
  if (pop && nbs.length >= 2) {
    const sum = nbs.reduce((t, r) => t + (popOf(r) || 0), 0);
    if (sum && pop > sum) add(8, `More people live in ${name} than in all ${nbs.length} of its neighbours put together.`);
  }

  /* size */
  const ar = rankBy(all, rec, (r) => r.area);
  if (ar && ar.rank <= 15) add(8 - ar.rank / 4, `It is the ${ar.rank === 1 ? '' : `${ordinal(ar.rank)} `}largest country on Earth, at ${num(area)} km².`);
  else if (area) {
    const twin = closest(all, rec, (r) => r.area, 0.9);
    if (twin) add(4.5, `At ${num(area)} km², ${name} is about the same size as ${twin.name}.`);
  }

  /* crowding */
  const dens = (r) => (popOf(r) && r.area > 500 ? popOf(r) / r.area : null);
  const dr = rankBy(all, rec, dens);
  if (dr && dr.rank <= 20) add(7, `It is one of the most crowded countries: about ${num(dens(rec))} people per km².`);
  else if (dr && dr.rank > dr.of - 20) add(7, `It is one of the emptiest countries: about ${num(dens(rec), 1)} people per km².`);

  /* borders and coast */
  const nCount = rec.neighbours ?? nbs.length;
  if (rec.landlocked) {
    const nbLocked = nbs.length && nbs.every((r) => r.landlocked);
    add(nbLocked ? 9 : 6, nbLocked ? `${name} is doubly landlocked: to reach the sea you must cross at least two borders.` : `${name} is landlocked: it has no coastline at all.`);
  } else if (nCount === 0) add(6, `${name} has no land borders at all: it is surrounded by water.`);
  if (nCount >= 8) add(7, `It borders ${nCount} countries, one of the highest counts in the world.`);
  else if (nCount === 1 && nbs[0]) add(6, `It shares a land border with only one country: ${nbs[0].name}.`);

  /* everyday life */
  if ((rec.drivesOn || c.drivesOn) === 'left') add(5, `People in ${name} drive on the left, like in the UK, Japan and Australia.`);
  const zones = rec.zones ?? (c.timezones || []).length;
  if (zones >= 3) add(Math.min(8, 4 + zones / 3), `It stretches across ${zones} time zones.`);
  const langs = rec.languages || c.languages || [];
  if (langs.length >= 3) add(Math.min(8, 3 + langs.length / 2), `It has ${langs.length} official languages, including ${listNames(langs.slice(0, 3))}.`);

  /* change since 2000, from the yearly history */
  const series = (k) => history?.series?.[k]?.points || [];
  const life = series('life');
  if (life.length >= 10) {
    const d = life.at(-1)[1] - life[0][1];
    if (d >= 4) add(6 + d / 4, `People in ${name} now live ${num(d, 1)} years longer than in ${life[0][0]}.`);
    else if (d <= -1) add(6, `Life expectancy has fallen by ${num(-d, 1)} years since ${life[0][0]}.`);
  }
  const g = series('gdppc');
  if (g.length >= 10 && g[0][1] > 0) {
    const x = g.at(-1)[1] / g[0][1];
    if (x >= 3) add(5 + Math.min(4, x / 2), `Income per person is ${num(x, 1)} times what it was in ${g[0][0]}.`);
  }
  const p = series('pop');
  if (p.length >= 10 && p[0][1] > 0) {
    const ch = (p.at(-1)[1] / p[0][1] - 1) * 100;
    if (ch >= 60) add(6, `Its population has grown ${num(ch, 0)}% since ${p[0][0]}.`);
    else if (ch <= -5) add(7, `Its population has shrunk by ${num(-ch, 0)}% since ${p[0][0]}.`);
  }

  /* cities */
  const urban = rec.stats?.urban?.[0];
  if (urban >= 88) add(5, `Almost everyone lives in a city: ${num(urban, 0)}% of people.`);
  else if (urban != null && urban <= 25) add(5, `Most people live in the countryside: only ${num(urban, 0)}% live in cities.`);

  return facts.sort((a, b) => b.score - a.score).map((f) => f.text);
}
