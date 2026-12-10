import fallback from '../../data/countries-fallback.json' with { type: 'json' };
import { dbLogger } from '../sources/http.js';
import { fetchAllCountries, mapCountry } from '../sources/restCountries.js';
import { fetchIndicatorAllCountries } from '../sources/worldBank.js';
import { fetchUsdRates } from '../sources/rates.js';

const DAY = 24 * 3600 * 1000;
export const FACTS_MAX_AGE = 7 * DAY;
/* The cron runs once a day; 20 hours means every daily run refreshes, even if Vercel starts it a bit early. */
export const DAILY_MAX_AGE = 20 * 3600 * 1000;

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Country facts, currencies and borders from REST Countries, with the bundled dataset filling any gaps. */
export async function refreshFacts(knex) {
  const log = dbLogger(knex);
  const { byIso3, okSets } = await fetchAllCountries({ log });
  const existing = Number((await knex('countries').count({ n: '*' }))[0].n);
  if (!okSets.includes(0) && existing > 0) {
    return { ok: false, message: 'REST Countries unreachable; kept the saved country facts', countries: existing };
  }
  const now = new Date();
  const fbBy = new Map(fallback.map((f) => [f.c3, f]));
  const codes = new Set([...fbBy.keys(), ...byIso3.keys()]);
  const mapped = [...codes].map((c) => mapCountry(fbBy.get(c), byIso3.get(c), now)).filter((m) => m.row.iso3 && m.row.name);

  const currencies = new Map();
  for (const m of mapped) for (const c of m.currencies) if (/^[A-Z]{3}$/.test(c.code)) currencies.set(c.code, c);

  await knex.transaction(async (trx) => {
    for (const part of chunk(mapped.map((m) => m.row), 100)) {
      await trx('countries').insert(part).onConflict('iso3').merge();
    }
    if (currencies.size) await trx('currencies').insert([...currencies.values()]).onConflict('code').merge();
    await trx('country_currencies').del();
    await trx('country_borders').del();
    const cc = mapped.flatMap((m) => m.currencies.filter((c) => currencies.has(c.code)).map((c) => ({ iso3: m.row.iso3, currency_code: c.code })));
    const bb = mapped.flatMap((m) => m.borders.filter((b) => /^[A-Z]{3}$/.test(b)).map((b) => ({ iso3: m.row.iso3, neighbour_iso3: b })));
    for (const part of chunk(cc, 500)) await trx('country_currencies').insert(part).onConflict().ignore();
    for (const part of chunk(bb, 500)) await trx('country_borders').insert(part).onConflict().ignore();
  });
  const live = mapped.filter((m) => m.row.source === 'restcountries').length;
  return {
    ok: okSets.includes(0),
    message: okSets.length === 3 ? 'All country facts refreshed' : `REST Countries answered ${okSets.length} of 3 calls; gaps filled from the bundled dataset`,
    countries: mapped.length,
    fromRestCountries: live,
  };
}

/** Latest value of each tracked World Bank indicator, for every country, in one call per indicator. */
/** First year kept for the trend charts. */
export const HISTORY_FROM = 2000;

/**
 * World Bank statistics. Daily it fetches the last 5 years; with `history` it fetches every year since 2000
 * (about 7 calls per statistic), which the seed and forced refreshes do, and the daily run does when history is missing.
 */
export async function refreshIndicators(knex, { history = false, log: say = () => {} } = {}) {
  const log = dbLogger(knex);
  const known = new Set((await knex('countries').select('iso3')).map((r) => r.iso3));
  const indicators = await knex('indicators').select('code', 'key');
  const now = new Date();
  const result = {};
  for (const ind of indicators) {
    try {
      const rows = (await fetchIndicatorAllCountries(ind.code, { log, fromYear: history ? HISTORY_FROM : undefined })).filter((r) => known.has(r.iso3));
      const dbRows = rows.map((r) => ({ iso3: r.iso3, indicator_code: ind.code, year: r.year, value: r.value, fetched_at: now }));
      for (const part of chunk(dbRows, 500)) await knex('indicator_values').insert(part).onConflict(['iso3', 'indicator_code', 'year']).merge(['value', 'fetched_at']);
      result[ind.key] = { ok: true, rows: dbRows.length };
      say(`  statistic ${ind.key}: ${dbRows.length} values saved`);
    } catch (err) {
      result[ind.key] = { ok: false, error: err.message };
      say(`  statistic ${ind.key}: failed (${err.message})`);
    }
  }
  return { ok: Object.values(result).some((r) => r.ok), history, indicators: result };
}

/** Today's exchange rates against the US dollar. History is kept, one row per currency per day. */
export async function refreshRates(knex) {
  const { asOfDate, rates } = await fetchUsdRates({ log: dbLogger(knex) });
  const now = new Date();
  const rows = Object.entries(rates).map(([code, rate]) => ({ currency_code: code, as_of_date: asOfDate, rate_per_usd: rate, fetched_at: now }));
  for (const part of chunk(rows, 500)) await knex('exchange_rates').insert(part).onConflict(['currency_code', 'as_of_date']).merge(['rate_per_usd', 'fetched_at']);
  return { ok: true, asOfDate, currencies: rows.length };
}

async function ageMs(knex, table, column) {
  const r = await knex(table).max({ t: column }).first();
  return r?.t ? Date.now() - new Date(r.t).getTime() : Infinity;
}

/** What the daily cron runs. Each part refreshes only when it is due, unless `force` is set. */
/** `log` (optional) is called with a line of progress text as each part runs. */
export async function refreshAll(knex, { force = false, log = () => {} } = {}) {
  const out = {};
  const run = async (name, due, fn) => {
    if (!force && !due) { out[name] = { skipped: true }; return; }
    log(`${name}: fetching…`);
    try { out[name] = await fn(knex); } catch (err) { out[name] = { ok: false, error: err.message }; }
    log(`${name}: ${out[name].ok === false ? `failed (${out[name].error || 'see summary'})` : 'done'}`);
  };
  await run('facts', (await ageMs(knex, 'countries', 'updated_at')) > FACTS_MAX_AGE, refreshFacts);
  /* Load the full history if fewer than 10 years are saved (a database seeded before trend charts existed). */
  const years = await knex('indicator_values').countDistinct({ n: 'year' }).first();
  const history = force || Number(years?.n || 0) < 10;
  await run('stats', history || (await ageMs(knex, 'indicator_values', 'fetched_at')) > DAILY_MAX_AGE, (k) => refreshIndicators(k, { history, log }));
  await run('rates', (await ageMs(knex, 'exchange_rates', 'fetched_at')) > DAILY_MAX_AGE, refreshRates);
  return out;
}
