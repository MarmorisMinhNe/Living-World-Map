import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { startMockSources } from './mock-sources.js';

/*
 * End-to-end API test against a real MySQL (or MariaDB) database and the mock sources.
 * Needs TEST_DATABASE_URL pointing at an empty, throwaway database; skipped otherwise.
 */
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('API with MySQL', () => {
  let mock, app, db, closeDb, refreshAll, clearCache;
  beforeAll(async () => {
    mock = await startMockSources();
    Object.assign(process.env, mock.env, { DATABASE_URL: url, CRON_SECRET: 'test-secret', GDELT_GAP_MS: '0' });
    ({ db, closeDb } = await import('../src/db.js'));
    ({ refreshAll } = await import('../src/services/refresh.js'));
    ({ clearCache } = await import('../src/routes/api.js'));
    app = (await import('../src/index.js')).default;
    await db().migrate.rollback(undefined, true);
    await db().migrate.latest();
  }, 60000);
  afterAll(async () => { await closeDb?.(); await mock?.close(); });

  it('falls back to the bundled facts when every source is down', async () => {
    Object.assign(mock.fail, { restcountries: true, worldbank: true, rates: true });
    const r = await refreshAll(db(), { force: true });
    expect(r.facts.countries).toBeGreaterThan(240);
    expect(r.stats.ok).toBe(false);
    expect(r.rates.ok).toBe(false);
    const res = await request(app).get('/api/countries/VNM');
    expect(res.status).toBe(200);
    expect(res.body.freshness.facts.stale).toBe(true);
    expect(res.body.stats).toEqual({});
    Object.assign(mock.fail, { restcountries: false, worldbank: false, rates: false });
    clearCache();
  });

  it('loads every source and serves the country list', async () => {
    const r = await refreshAll(db(), { force: true });
    expect(r.facts.ok).toBe(true);
    expect(r.facts.fromRestCountries).toBeGreaterThan(240);
    expect(Object.values(r.stats.indicators).every((x) => x.ok)).toBe(true);
    const res = await request(app).get('/api/countries');
    expect(res.status).toBe(200);
    const vn = res.body.countries.find((c) => c.iso3 === 'VNM');
    expect(vn).toMatchObject({ ccn3: '704', name: 'Vietnam', capital: 'Hanoi' });
    expect(vn.population).toBeGreaterThan(1e6);
    expect(vn.stats.gdppc[0]).toBeGreaterThan(0);
    expect(vn.stats.life[1]).toBeGreaterThan(2000);
    expect(vn).toMatchObject({ landlocked: false, neighbours: 3, drivesOn: 'right' });
    expect(vn.area).toBeGreaterThan(300000);
    expect(res.headers['cache-control']).toMatch(/s-maxage=3600/);
  });

  it('serves a full profile with rates, stats and neighbours', async () => {
    const res = await request(app).get('/api/countries/vnm');
    expect(res.status).toBe(200);
    expect(res.body.country.capitalLatLon).toHaveLength(2);
    expect(res.body.stats.pop.year).toBeGreaterThan(2000);
    expect(res.body.currencies[0]).toMatchObject({ code: 'VND', perUsd: 25410.5, asOf: '2026-12-04' });
    expect(res.body.neighbours.map((n) => n.iso3).sort()).toEqual(['CHN', 'KHM', 'LAO']);
    expect(res.body.freshness.stats.stale).toBe(false);
  });

  it('serves every saved year for the trend charts', async () => {
    const res = await request(app).get('/api/countries/VNM/history');
    expect(res.status).toBe(200);
    const pop = res.body.series.pop.points;
    expect(pop.length).toBeGreaterThan(20);
    expect(pop[0][0]).toBe(2000);
    expect(pop.at(-1)[0]).toBeGreaterThan(pop[0][0]);
    expect((await request(app).get('/api/countries/ZZZ/history')).status).toBe(404);
  });

  it('serves one statistic for every country and year, for the time slider', async () => {
    const res = await request(app).get('/api/stats/pop/history');
    expect(res.status).toBe(200);
    expect(res.body.from).toBe(2000);
    expect(res.body.values.VNM).toHaveLength(res.body.to - res.body.from + 1);
    expect((await request(app).get('/api/stats/nope/history')).status).toBe(404);
  });

  it('serves live headlines from Google News, falls back to GDELT, and keeps a saved copy', async () => {
    const vn = await request(app).get('/api/countries/VNM/news');
    expect(vn.status).toBe(200);
    expect(vn.body.scope).toBe('local');
    expect(vn.body.articles.map((a) => a.title)).toEqual(['Tin nóng hôm nay & mai', 'Second story about Vietnam']);
    expect(vn.body.articles[0]).toMatchObject({ domain: 'VnExpress', seenAt: '2026-12-04T08:10:00.000Z' });
    const fr = await request(app).get('/api/countries/FRA/news');
    expect(fr.body.scope).toBe('mentions');
    /* Google News unreachable: GDELT answers instead */
    mock.fail.googlenews = true;
    const th = await request(app).get('/api/countries/THA/news');
    expect(th.body.articles.length).toBeGreaterThan(0);
    /* both down: the saved copy, or a clear reason */
    await db()('news_cache').update({ fetched_at: new Date(Date.now() - 3600e3) });
    mock.fail.gdelt = true;
    const again = await request(app).get('/api/countries/VNM/news');
    expect(again.body.stale).toBe(true);
    const down = await request(app).get('/api/countries/DEU/news');
    expect(down.status).toBe(503);
    expect(down.body.message).toMatch(/Google News: .*fetch failed.*GDELT: .*limit requests/);
    Object.assign(mock.fail, { gdelt: false, googlenews: false });
  });

  it('maps Kosovo between World Bank and ISO codes', async () => {
    const res = await request(app).get('/api/countries/UNK');
    expect(res.body.stats.pop.value).toBe(1.7e6);
  });

  it('caches weather for 15 minutes and serves the stale copy if the source fails', async () => {
    const a = await request(app).get('/api/countries/VNM/weather');
    expect(a.body.weather).toMatchObject({ temperatureC: 24.3, place: 'Hanoi', atCapital: true, stale: false });
    const before = mock.calls.filter((c) => c.startsWith('/om/')).length;
    await request(app).get('/api/countries/VNM/weather');
    expect(mock.calls.filter((c) => c.startsWith('/om/')).length).toBe(before);
    await db()('weather_current').update({ fetched_at: new Date(Date.now() - 3600e3) });
    mock.fail.openmeteo = true;
    const c = await request(app).get('/api/countries/VNM/weather');
    expect(c.body.weather.stale).toBe(true);
    const d = await request(app).get('/api/countries/FRA/weather');
    expect(d.status).toBe(503);
    mock.fail.openmeteo = false;
  });

  it('rejects bad codes and unknown countries', async () => {
    expect((await request(app).get('/api/countries/VN')).status).toBe(400);
    expect((await request(app).get('/api/countries/ZZZ')).status).toBe(404);
    expect((await request(app).get('/api/nope')).status).toBe(404);
  });

  it('protects the cron route and logs every fetch', async () => {
    expect((await request(app).get('/api/cron/refresh')).status).toBe(401);
    const ok = await request(app).get('/api/cron/refresh').set('Authorization', 'Bearer test-secret');
    expect(ok.status).toBe(200);
    expect(ok.body.facts.skipped).toBe(true);
    expect(ok.body.stats.skipped).toBe(true);
    const h = await request(app).get('/api/health');
    expect(h.body).toMatchObject({ ok: true, database: 'up' });
    expect(Object.keys(h.body.lastSuccess).sort()).toEqual(['gdelt', 'googlenews', 'openmeteo', 'rates', 'restcountries', 'worldbank']);
  });
  it('serves a capital city panel from Wikipedia and Wikidata, with a saved copy', async () => {
    const vn = await request(app).get('/api/countries/VNM/capital');
    expect(vn.status).toBe(200);
    expect(vn.body.name).toBe('Hanoi');
    expect(vn.body.info).toMatchObject({ title: 'Hanoi', extract: 'Hanoi is the capital of Vietnam.', population: 8435700, populationYear: 2019, elevationM: 19, areaKm2: 3358.6, founded: '1010' });
    expect(vn.body.info.image.url).toMatch(/^https:/);
    /* a same-named page far from the capital is skipped */
    const th = await request(app).get('/api/countries/THA/capital');
    expect(th.body.info.title).toBe('Bangkok');
    /* Wikipedia down: the saved copy is served, marked stale; with no copy, the name and place still come back */
    mock.fail.wikipedia = true;
    await db()('capital_cache').update({ fetched_at: new Date(Date.now() - 30 * 86400e3) });
    const again = await request(app).get('/api/countries/VNM/capital');
    expect(again.body.stale).toBe(true);
    expect(again.body.info.title).toBe('Hanoi');
    const fr = await request(app).get('/api/countries/FRA/capital');
    expect(fr.status).toBe(200);
    expect(fr.body.info).toBe(null);
    expect(fr.body.name).toBe('Paris');
    expect(fr.body.latLon).toHaveLength(2);
    mock.fail.wikipedia = false;
  });
});
