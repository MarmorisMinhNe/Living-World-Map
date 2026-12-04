import { fetchJSON } from './http.js';

const BASE = () => process.env.REST_COUNTRIES_URL || 'https://restcountries.com/v3.1';

/* REST Countries limits /all to 10 fields per request, so the facts come in three calls joined on cca3. */
export const FIELD_SETS = [
  ['cca3', 'cca2', 'ccn3', 'name', 'capital', 'capitalInfo', 'region', 'subregion', 'area', 'population'],
  ['cca3', 'languages', 'currencies', 'flags', 'flag', 'idd', 'unMember', 'independent', 'landlocked', 'car'],
  ['cca3', 'timezones', 'borders', 'latlng'],
];

/**
 * Loads every country. Each field set is fetched on its own, so one failed call only loses its fields.
 * Returns { byIso3: Map<iso3, mergedRaw>, okSets: number[] }.
 */
export async function fetchAllCountries({ log } = {}) {
  const results = await Promise.allSettled(
    FIELD_SETS.map((fields) => fetchJSON(`${BASE()}/all?fields=${fields.join(',')}`, { source: 'restcountries', log })),
  );
  const byIso3 = new Map();
  const okSets = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled' || !Array.isArray(r.value)) return;
    okSets.push(i);
    for (const c of r.value) {
      if (!c || !c.cca3) continue;
      byIso3.set(c.cca3, { ...(byIso3.get(c.cca3) || {}), ...c });
    }
  });
  return { byIso3, okSets };
}

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Builds the database rows for one country from the bundled fallback record, overlaid with
 * whatever REST Countries returned. Either argument may be missing.
 */
export function mapCountry(fb, raw, now = new Date()) {
  fb = fb || {};
  raw = raw || {};
  const iso3 = raw.cca3 || fb.c3;
  const capLL = Array.isArray(raw.capitalInfo?.latlng) && raw.capitalInfo.latlng.length === 2 ? raw.capitalInfo.latlng : fb.cll;
  const idd = raw.idd;
  const calling = idd?.root ? idd.root + ((idd.suffixes || []).length === 1 ? idd.suffixes[0] : '') : fb.cc || null;
  const currencies = raw.currencies
    ? Object.entries(raw.currencies).map(([code, v]) => ({ code, name: v?.name || code, symbol: v?.symbol || null }))
    : (fb.cur || []).map(([code, name, symbol]) => ({ code, name, symbol: symbol || null }));
  const centre = Array.isArray(raw.latlng) && raw.latlng.length === 2 ? raw.latlng : fb.ll;
  const row = {
    iso3,
    iso2: raw.cca2 || fb.c2 || null,
    ccn3: raw.ccn3 || fb.id || null,
    name: raw.name?.common || fb.n,
    official_name: raw.name?.official || fb.o || null,
    capital: (raw.capital || fb.cap || [])[0] || null,
    capital_lat: Array.isArray(capLL) && capLL.length === 2 ? num(capLL[0]) : null,
    capital_lon: Array.isArray(capLL) && capLL.length === 2 ? num(capLL[1]) : null,
    center_lat: centre ? num(centre[0]) : null,
    center_lon: centre ? num(centre[1]) : null,
    region: raw.region || fb.r || null,
    subregion: raw.subregion || fb.s || null,
    area_km2: num(raw.area ?? fb.a),
    population: num(raw.population),
    languages: JSON.stringify(raw.languages ? Object.values(raw.languages) : fb.l || []),
    timezones: JSON.stringify(raw.timezones || []),
    flag_svg_url: typeof raw.flags?.svg === 'string' && raw.flags.svg.startsWith('https://') ? raw.flags.svg : null,
    flag_emoji: raw.flag || fb.f || null,
    calling_code: calling,
    un_member: raw.unMember ?? fb.un ?? null,
    independent: raw.independent ?? fb.ind ?? null,
    landlocked: raw.landlocked ?? fb.lk ?? null,
    drives_on: raw.car?.side || null,
    source: raw.name ? 'restcountries' : 'fallback',
    updated_at: now,
  };
  const borders = raw.borders || fb.b || [];
  return { row, currencies, borders };
}
