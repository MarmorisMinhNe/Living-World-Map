import fallback from '../../data/countries-fallback.json' with { type: 'json' };
/* Capital coordinates bundled with the app, for databases seeded while REST Countries was unreachable. */
const BUNDLED_CAP = new Map(fallback.filter((c) => c.cll).map((c) => [c.c3, c.cll]));
import { dbLogger } from '../sources/http.js';
import { fetchHeadlines } from '../sources/gdelt.js';
import { fetchGoogleNews } from '../sources/googleNews.js';
import { fetchCurrentWeather } from '../sources/openMeteo.js';
import { fetchCapitalInfo } from '../sources/wikipedia.js';
import { refreshRates } from './refresh.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
export const WEATHER_MAX_AGE = 15 * 60 * 1000;

const n = (v) => (v === null || v === undefined ? null : Number(v));
const parseJSON = (v, d) => {
  if (v === null || v === undefined) return d;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return d; }
};
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** Latest year per country and indicator. */
function latestValues(knex, iso3) {
  const latest = knex('indicator_values').select('iso3', 'indicator_code').max({ year: 'year' }).groupBy('iso3', 'indicator_code');
  if (iso3) latest.where('iso3', iso3);
  return knex('indicator_values as v')
    .join(latest.as('m'), function on() {
      this.on('v.iso3', 'm.iso3').andOn('v.indicator_code', 'm.indicator_code').andOn('v.year', 'm.year');
    })
    .join('indicators as i', 'i.code', 'v.indicator_code')
    .select('v.iso3', 'i.key', 'i.name', 'i.unit', 'i.sort', 'v.year', 'v.value', 'v.fetched_at');
}

/** Every country, small enough to load once for hover cards and search. */
export async function listCountries(knex) {
  const [rows, pops, borders] = await Promise.all([
    knex('countries').select('iso3', 'iso2', 'ccn3', 'name', 'official_name', 'capital', 'region', 'subregion', 'flag_emoji', 'population', 'center_lat', 'center_lon',
      'area_km2', 'landlocked', 'drives_on', 'languages', 'timezones', 'un_member', 'capital_lat', 'capital_lon').orderBy('name'),
    latestValues(knex),
    knex('country_borders').select('iso3').count({ n: '*' }).groupBy('iso3'),
  ]);
  const nbBy = new Map(borders.map((b) => [b.iso3, Number(b.n)]));
  /* Latest value of every statistic per country, as { key: [value, year] }, for colouring the globe. */
  const statsBy = new Map();
  for (const v of pops) {
    if (!statsBy.has(v.iso3)) statsBy.set(v.iso3, {});
    statsBy.get(v.iso3)[v.key] = [n(v.value), v.year];
  }
  return rows.map((r) => {
    const st = statsBy.get(r.iso3) || {};
    const p = st.pop ? { value: st.pop[0], year: st.pop[1] } : null;
    return {
      stats: st,
      iso3: r.iso3, iso2: r.iso2, ccn3: r.ccn3, name: r.name, officialName: r.official_name,
      capital: r.capital, region: r.region, subregion: r.subregion, flag: r.flag_emoji,
      population: p ? n(p.value) : n(r.population), populationYear: p ? p.year : null,
      center: r.center_lat === null ? null : [n(r.center_lat), n(r.center_lon)],
      /* small extras for fun facts and the quiz */
      capitalLL: r.capital_lat === null ? BUNDLED_CAP.get(r.iso3) || null : [n(r.capital_lat), n(r.capital_lon)],
      area: n(r.area_km2), landlocked: r.landlocked === null ? null : !!r.landlocked, drivesOn: r.drives_on || null,
      languages: parseJSON(r.languages, []), zones: parseJSON(r.timezones, []).length, neighbours: nbBy.get(r.iso3) || 0, un: !!r.un_member,
    };
  });
}

/** One statistic for every country and every saved year, for the time slider: { from, to, values: { ISO3: [v_from..v_to] } }. */
export async function statHistory(knex, key) {
  const ind = await knex('indicators').where({ key }).first('code', 'name');
  if (!ind) return null;
  const rows = await knex('indicator_values').where('indicator_code', ind.code).select('iso3', 'year', 'value');
  if (!rows.length) return { key, name: ind.name, from: null, to: null, values: {} };
  const from = Math.min(...rows.map((r) => r.year)), to = Math.max(...rows.map((r) => r.year));
  const values = {};
  for (const r of rows) {
    if (!values[r.iso3]) values[r.iso3] = new Array(to - from + 1).fill(null);
    values[r.iso3][r.year - from] = n(r.value);
  }
  return { key, name: ind.name, from, to, values };
}

export const NEWS_MAX_AGE = 30 * 60 * 1000;
/** Live headlines for a country, saved for 30 minutes; the saved copy is served if GDELT fails. */
export async function getNews(knex, iso3) {
  const c = await knex('countries').where({ iso3 }).first('iso3', 'iso2', 'name');
  if (!c) return null;
  const cached = await knex('news_cache').where({ iso3 }).first();
  const shape = (row, stale) => ({ scope: row.scope, articles: parseJSON(row.articles_json, []), fetchedAt: iso(row.fetched_at), stale });
  if (cached && Date.now() - new Date(cached.fetched_at) < NEWS_MAX_AGE) return shape(cached, false);
  try {
    /* Google News first (fast, and has local editions); GDELT if Google News can't be reached or finds nothing. */
    const log = dbLogger(knex);
    let found = null, firstError = null;
    try { found = await fetchGoogleNews(c.name, c.iso2, { log, target: iso3 }); } catch (err) { firstError = err; }
    if (!found?.articles.length) {
      try { found = await fetchHeadlines(c.name, { log, target: iso3 }); } catch (err) {
        if (!found) throw new Error([firstError && `Google News: ${firstError.message}`, `GDELT: ${err.message}`].filter(Boolean).join('; '));
      }
    }
    const { scope, articles } = found;
    const row = { iso3, scope, articles_json: JSON.stringify(articles), fetched_at: new Date() };
    await knex('news_cache').insert(row).onConflict('iso3').merge();
    return shape(row, false);
  } catch (err) {
    if (cached) return shape(cached, true);
    return { unavailable: true, error: err.message };
  }
}

export const CAPITAL_MAX_AGE = 7 * DAY;

/**
 * The capital city panel: Wikipedia summary and photo, plus population, elevation, area and founding year
 * from Wikidata. Saved for a week; a stale copy is served if Wikipedia can't be reached. Even with nothing
 * from Wikipedia, the name and position are returned so the panel still has something to show.
 */
export async function getCapital(knex, iso3) {
  const c = await knex('countries').where({ iso3 }).first('iso3', 'name', 'capital', 'capital_lat', 'capital_lon');
  if (!c) return null;
  if (!c.capital) return { iso3, none: true };
  const ll = c.capital_lat === null ? BUNDLED_CAP.get(iso3) || null : [n(c.capital_lat), n(c.capital_lon)];
  const base = { iso3, name: c.capital, country: c.name, latLon: ll };
  const cached = await knex('capital_cache').where({ iso3 }).first();
  const shape = (row, stale) => ({ ...base, info: parseJSON(row.info_json, null), fetchedAt: iso(row.fetched_at), stale });
  if (cached && Date.now() - new Date(cached.fetched_at) < CAPITAL_MAX_AGE) return shape(cached, false);
  try {
    const info = await fetchCapitalInfo(c.capital, c.name, ll, { log: dbLogger(knex), target: iso3 });
    const row = { iso3, info_json: JSON.stringify(info), fetched_at: new Date() };
    await knex('capital_cache').insert(row).onConflict('iso3').merge();
    return shape(row, false);
  } catch (err) {
    if (cached) return shape(cached, true);
    return { ...base, info: null, error: err.message };
  }
}

/** Every saved year of every statistic for one country, oldest first, for the trend charts. */
export async function getHistory(knex, iso3) {
  const c = await knex('countries').where({ iso3 }).first('iso3');
  if (!c) return null;
  const rows = await knex('indicator_values as v').join('indicators as i', 'i.code', 'v.indicator_code')
    .where('v.iso3', iso3).select('i.key', 'i.name', 'i.unit', 'i.sort', 'v.year', 'v.value').orderBy(['i.sort', 'v.year']);
  const series = {};
  for (const r of rows) {
    if (!series[r.key]) series[r.key] = { name: r.name, unit: r.unit, points: [] };
    series[r.key].points.push([r.year, n(r.value)]);
  }
  return { iso3, series };
}

let ratesAttempt = 0;

/** Full profile for the country panel: facts, latest statistics, currencies with rates, neighbours, and how fresh each part is. */
export async function getProfile(knex, iso3) {
  const c = await knex('countries').where({ iso3 }).first();
  if (!c) return null;

  /* Safety net: if the daily cron has not run for 2 days, refresh rates now (one quick call, at most once an hour). */
  const lastRates = await knex('exchange_rates').max({ t: 'fetched_at' }).first();
  if ((!lastRates?.t || Date.now() - new Date(lastRates.t) > 2 * DAY) && Date.now() - ratesAttempt > HOUR) {
    ratesAttempt = Date.now();
    try { await refreshRates(knex); } catch { /* serve what we have */ }
  }

  const [stats, currencies, neighbours, rateDate] = await Promise.all([
    latestValues(knex, iso3).orderBy('i.sort'),
    knex('country_currencies as cc').join('currencies as cu', 'cu.code', 'cc.currency_code').where('cc.iso3', iso3).select('cu.code', 'cu.name', 'cu.symbol'),
    knex('country_borders as b').leftJoin('countries as n', 'n.iso3', 'b.neighbour_iso3').where('b.iso3', iso3).select('b.neighbour_iso3 as iso3', 'n.name').orderBy('n.name'),
    knex('exchange_rates').max({ d: 'as_of_date' }).first(),
  ]);
  const latestRateDate = rateDate?.d || null;
  const rates = latestRateDate && currencies.length
    ? await knex('exchange_rates').where('as_of_date', latestRateDate).whereIn('currency_code', currencies.map((x) => x.code)).select('currency_code', 'rate_per_usd', 'fetched_at')
    : [];
  const rateBy = new Map(rates.map((r) => [r.currency_code, r]));
  const statsFetched = stats.reduce((m, s) => Math.max(m, new Date(s.fetched_at).getTime()), 0);
  const ratesFetched = rates.reduce((m, r) => Math.max(m, new Date(r.fetched_at).getTime()), 0);
  const asDate = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

  return {
    country: {
      iso3: c.iso3, iso2: c.iso2, ccn3: c.ccn3, name: c.name, officialName: c.official_name,
      capital: c.capital,
      capitalLatLon: c.capital_lat === null ? BUNDLED_CAP.get(c.iso3) || null : [n(c.capital_lat), n(c.capital_lon)],
      center: c.center_lat === null ? null : [n(c.center_lat), n(c.center_lon)],
      region: c.region, subregion: c.subregion, areaKm2: n(c.area_km2),
      population: n(c.population),
      languages: parseJSON(c.languages, []), timezones: parseJSON(c.timezones, []),
      flagSvg: c.flag_svg_url, flagEmoji: c.flag_emoji, callingCode: c.calling_code,
      unMember: c.un_member === null ? null : !!c.un_member,
      independent: c.independent === null ? null : !!c.independent,
      landlocked: c.landlocked === null ? null : !!c.landlocked,
      drivesOn: c.drives_on,
    },
    stats: Object.fromEntries(stats.map((s) => [s.key, { name: s.name, unit: s.unit, year: s.year, value: n(s.value) }])),
    currencies: currencies.map((cu) => {
      const r = rateBy.get(cu.code);
      return { code: cu.code, name: cu.name, symbol: cu.symbol, perUsd: cu.code === 'USD' ? 1 : r ? n(r.rate_per_usd) : null, asOf: r || cu.code === 'USD' ? asDate(latestRateDate) : null };
    }),
    neighbours: neighbours.map((x) => ({ iso3: x.iso3, name: x.name || x.iso3, known: !!x.name })),
    freshness: {
      facts: { updatedAt: iso(c.updated_at), source: c.source, stale: Date.now() - new Date(c.updated_at) > 8 * DAY || c.source !== 'restcountries' },
      stats: { updatedAt: statsFetched ? iso(statsFetched) : null, stale: !statsFetched || Date.now() - statsFetched > 2 * DAY },
      rates: { updatedAt: ratesFetched ? iso(ratesFetched) : null, asOf: asDate(latestRateDate), stale: !ratesFetched || Date.now() - ratesFetched > 2 * DAY },
    },
  };
}

/** Current weather at the capital (or the country's centre), cached for 15 minutes. */
export async function getWeather(knex, iso3) {
  const c = await knex('countries').where({ iso3 }).first('iso3', 'capital', 'capital_lat', 'capital_lon', 'center_lat', 'center_lon');
  if (!c) return null;
  const cached = await knex('weather_current').where({ iso3 }).first();
  if (cached && Date.now() - new Date(cached.fetched_at) < WEATHER_MAX_AGE) return shapeWeather(cached, c, false);

  const capLL = c.capital_lat !== null ? [n(c.capital_lat), n(c.capital_lon)] : BUNDLED_CAP.get(iso3) || null;
  const atCapital = !!capLL;
  const lat = atCapital ? capLL[0] : n(c.center_lat);
  const lon = atCapital ? capLL[1] : n(c.center_lon);
  if (lat === null || lon === null) return cached ? shapeWeather(cached, c, true) : { unavailable: true };
  try {
    const w = await fetchCurrentWeather(lat, lon, { log: dbLogger(knex), target: iso3 });
    const row = { iso3, lat, lon, at_capital: atCapital, ...w, fetched_at: new Date() };
    await knex('weather_current').insert(row).onConflict('iso3').merge();
    return shapeWeather(row, c, false);
  } catch (err) {
    if (cached) return shapeWeather(cached, c, true);
    return { unavailable: true, error: err.message };
  }
}

function shapeWeather(w, c, stale) {
  return {
    place: w.at_capital ? c.capital : null,
    atCapital: !!w.at_capital,
    observedAt: w.observed_at,
    temperatureC: n(w.temperature_c), feelsLikeC: n(w.feels_like_c), humidityPct: n(w.humidity_pct),
    windKmh: n(w.wind_kmh), weatherCode: n(w.weather_code), isDay: w.is_day === null ? null : !!w.is_day,
    utcOffsetSec: n(w.utc_offset_sec), timezone: w.timezone,
    fetchedAt: iso(w.fetched_at), stale,
  };
}

/** Last successful fetch per source, for /api/health. */
export async function sourceStatus(knex) {
  const rows = await knex('source_fetches').where('ok', true).groupBy('source').select('source').max({ last: 'started_at' });
  return Object.fromEntries(rows.map((r) => [r.source, iso(r.last)]));
}
