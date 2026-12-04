import { Router } from 'express';
import { db } from '../db.js';
import { getCapital, getHistory, getNews, getProfile, getWeather, listCountries, sourceStatus, statHistory } from '../services/countries.js';
import { refreshAll } from '../services/refresh.js';

/* Small in-memory cache per server instance, in front of MySQL. Vercel's CDN also caches via Cache-Control. */
const memo = new Map();
async function cached(key, ttlMs, fn) {
  const hit = memo.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await fn();
  memo.set(key, { value, until: Date.now() + ttlMs });
  if (memo.size > 1000) memo.delete(memo.keys().next().value);
  return value;
}
export const clearCache = () => memo.clear();

const ISO3 = /^[A-Z]{3}$/;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function apiRouter() {
  const r = Router();

  r.get('/countries', wrap(async (_req, res) => {
    const countries = await cached('countries', 3600e3, () => listCountries(db()));
    res.set('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    res.json({ countries });
  }));

  r.get('/countries/:iso3', wrap(async (req, res) => {
    const iso3 = String(req.params.iso3).toUpperCase();
    if (!ISO3.test(iso3)) return res.status(400).json({ error: 'bad_code', message: 'Use a 3-letter country code, like VNM.' });
    const profile = await cached(`p:${iso3}`, 600e3, () => getProfile(db(), iso3));
    if (!profile) return res.status(404).json({ error: 'not_found', message: `No country with code ${iso3}.` });
    res.set('Cache-Control', 'public, max-age=60, s-maxage=600, stale-while-revalidate=3600');
    res.json(profile);
  }));

  r.get('/countries/:iso3/history', wrap(async (req, res) => {
    const iso3 = String(req.params.iso3).toUpperCase();
    if (!ISO3.test(iso3)) return res.status(400).json({ error: 'bad_code', message: 'Use a 3-letter country code, like VNM.' });
    const h = await cached(`h:${iso3}`, 3600e3, () => getHistory(db(), iso3));
    if (!h) return res.status(404).json({ error: 'not_found', message: `No country with code ${iso3}.` });
    res.set('Cache-Control', 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400');
    res.json(h);
  }));

  r.get('/countries/:iso3/news', wrap(async (req, res) => {
    const iso3 = String(req.params.iso3).toUpperCase();
    if (!ISO3.test(iso3)) return res.status(400).json({ error: 'bad_code', message: 'Use a 3-letter country code, like VNM.' });
    const news = await getNews(db(), iso3);
    if (!news) return res.status(404).json({ error: 'not_found', message: `No country with code ${iso3}.` });
    if (news.unavailable) return res.status(503).json({ error: 'news_unavailable', message: `The news service did not answer: ${news.error || 'unknown error'}` });
    res.set('Cache-Control', news.stale ? 'no-store' : 'public, max-age=300, s-maxage=1800');
    res.json(news);
  }));

  r.get('/countries/:iso3/capital', wrap(async (req, res) => {
    const iso3 = String(req.params.iso3).toUpperCase();
    if (!ISO3.test(iso3)) return res.status(400).json({ error: 'bad_code', message: 'Use a 3-letter country code, like VNM.' });
    const cap = await getCapital(db(), iso3);
    if (!cap) return res.status(404).json({ error: 'not_found', message: `No country with code ${iso3}.` });
    res.set('Cache-Control', cap.info && !cap.stale ? 'public, max-age=3600, s-maxage=86400' : 'no-store');
    res.json(cap);
  }));

  r.get('/stats/:key/history', wrap(async (req, res) => {
    const key = String(req.params.key);
    if (!/^[a-z]{2,10}$/.test(key)) return res.status(400).json({ error: 'bad_key', message: 'Unknown statistic.' });
    const h = await cached(`sh:${key}`, 3600e3, () => statHistory(db(), key));
    if (!h) return res.status(404).json({ error: 'not_found', message: `No statistic called ${key}.` });
    res.set('Cache-Control', 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400');
    res.json(h);
  }));

  r.get('/countries/:iso3/weather', wrap(async (req, res) => {
    const iso3 = String(req.params.iso3).toUpperCase();
    if (!ISO3.test(iso3)) return res.status(400).json({ error: 'bad_code', message: 'Use a 3-letter country code, like VNM.' });
    const w = await getWeather(db(), iso3);
    if (!w) return res.status(404).json({ error: 'not_found', message: `No country with code ${iso3}.` });
    if (w.unavailable) return res.status(503).json({ error: 'weather_unavailable', message: 'The weather service could not be reached.' });
    res.set('Cache-Control', w.stale ? 'no-store' : 'public, max-age=60, s-maxage=300');
    res.json({ weather: w });
  }));

  r.get('/health', wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await db().raw('select 1');
      res.json({ ok: true, database: 'up', lastSuccess: await sourceStatus(db()) });
    } catch (err) {
      res.status(503).json({ ok: false, database: 'down', message: err.message });
    }
  }));

  /* Vercel Cron calls this once a day and sends "Authorization: Bearer <CRON_SECRET>" automatically. */
  r.get('/cron/refresh', wrap(async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.get('authorization') !== `Bearer ${secret}`) {
      return res.status(401).json({ error: 'unauthorized', message: 'Missing or wrong CRON_SECRET.' });
    }
    const result = await refreshAll(db(), { force: req.query.force === '1' });
    clearCache();
    res.set('Cache-Control', 'no-store');
    res.json(result);
  }));

  r.use((_req, res) => res.status(404).json({ error: 'not_found', message: 'No such API route.' }));

  // eslint-disable-next-line no-unused-vars
  r.use((err, _req, res, _next) => {
    console.error(err);
    const dbDown = /ECONNREFUSED|ER_ACCESS_DENIED|ETIMEDOUT|DATABASE_URL|PROTOCOL_CONNECTION_LOST/.test(String(err.code || err.message));
    res.status(dbDown ? 503 : 500).json({
      error: dbDown ? 'database_unavailable' : 'server_error',
      message: dbDown ? 'The database is not reachable right now.' : 'Something went wrong on the server.',
    });
  });
  return r;
}
