import { fetchJSON, SourceError } from './http.js';

/*
 * Live headlines from the GDELT DOC 2.0 API (free, no key): https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/
 * First try news published in the country (any language); if that finds nothing, news in English that mention it.
 * GDELT asks for at most one request every 5 seconds, so callers cache the result.
 */
const BASE = () => process.env.GDELT_URL || 'https://api.gdeltproject.org/api/v2/doc/doc';

/** GDELT names countries without spaces or punctuation: "United States" -> "unitedstates". */
export const gdeltCountry = (name) => String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/gi, '').toLowerCase();

/** Keeps only safe, useful fields, drops duplicates and anything without an http(s) link. */
export function mapArticles(body, limit = 8) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(body?.articles) ? body.articles : []) {
    const url = typeof a.url === 'string' ? a.url : '';
    const title = typeof a.title === 'string' ? a.title.trim() : '';
    if (!/^https?:\/\//.test(url) || !title) continue;
    const key = title.toLowerCase().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    /* seendate looks like 20261204T081500Z */
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(a.seendate || '');
    out.push({
      title: title.slice(0, 300), url, domain: String(a.domain || '').slice(0, 100), language: String(a.language || '').slice(0, 40),
      seenAt: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/* GDELT allows one request every 5 seconds per server: queue our calls so they never come closer than that. */
const GAP_MS = Number(process.env.GDELT_GAP_MS ?? 5500);
let nextSlot = 0;
async function waitTurn() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

async function query(q, { log, target }) {
  await waitTurn();
  const url = `${BASE()}?query=${encodeURIComponent(q)}&mode=artlist&format=json&sort=datedesc&timespan=3d&maxrecords=25`;
  const body = await fetchJSON(url, { source: 'gdelt', target, log, timeoutMs: 20000 });
  return mapArticles(body);
}

export async function fetchHeadlines(name, { log, target } = {}) {
  if (!name) throw new SourceError('No country name');
  let local = [], firstError = null;
  try { local = await query(`sourcecountry:${gdeltCountry(name)}`, { log, target }); } catch (err) { firstError = err; }
  if (local.length) return { scope: 'local', articles: local };
  try {
    return { scope: 'mentions', articles: await query(`"${name}" sourcelang:english`, { log, target }) };
  } catch (err) {
    throw firstError || err;
  }
}
