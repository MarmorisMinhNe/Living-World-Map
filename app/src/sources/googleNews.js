import { fetchText, SourceError } from './http.js';

/*
 * Headlines from Google News RSS feeds (free, no key).
 * Countries with their own Google News edition get that edition's top stories, in the local language
 * (Vietnam: VnExpress, Tuổi Trẻ, ...). Other countries get English stories that mention them.
 */
const BASE = () => process.env.GOOGLE_NEWS_URL || 'https://news.google.com';

/* ISO2 -> [language, ceid language] of the country's Google News edition */
const EDITIONS = {
  VN: ['vi', 'vi'], JP: ['ja', 'ja'], KR: ['ko', 'ko'], TW: ['zh-TW', 'zh-Hant'], HK: ['zh-HK', 'zh-Hant'], TH: ['th', 'th'], ID: ['id', 'id'],
  MY: ['en-MY', 'en'], SG: ['en-SG', 'en'], PH: ['en-PH', 'en'], IN: ['en-IN', 'en'], PK: ['en-PK', 'en'], BD: ['bn', 'bn'],
  AU: ['en-AU', 'en'], NZ: ['en-NZ', 'en'], US: ['en-US', 'en'], CA: ['en-CA', 'en'], GB: ['en-GB', 'en'], IE: ['en-IE', 'en'],
  ZA: ['en-ZA', 'en'], NG: ['en-NG', 'en'], KE: ['en-KE', 'en'], GH: ['en-GH', 'en'], UG: ['en-UG', 'en'], TZ: ['en-TZ', 'en'],
  FR: ['fr', 'fr'], BE: ['fr', 'fr'], CH: ['de', 'de'], DE: ['de', 'de'], AT: ['de', 'de'], IT: ['it', 'it'], ES: ['es', 'es'],
  PT: ['pt-PT', 'pt-150'], BR: ['pt-BR', 'pt-419'], MX: ['es-419', 'es-419'], AR: ['es-419', 'es-419'], CO: ['es-419', 'es-419'],
  CL: ['es-419', 'es-419'], PE: ['es-419', 'es-419'], VE: ['es-419', 'es-419'], CU: ['es-419', 'es-419'], NL: ['nl', 'nl'],
  SE: ['sv', 'sv'], NO: ['no', 'no'], PL: ['pl', 'pl'], CZ: ['cs', 'cs'], HU: ['hu', 'hu'], RO: ['ro', 'ro'], GR: ['el', 'el'],
  UA: ['uk', 'uk'], RU: ['ru', 'ru'], TR: ['tr', 'tr'], IL: ['he', 'he'], EG: ['ar', 'ar'], SA: ['ar', 'ar'], AE: ['ar', 'ar'],
  LB: ['ar', 'ar'], MA: ['fr', 'fr'], SN: ['fr', 'fr'], ET: ['en', 'en'], ZW: ['en', 'en'], BW: ['en', 'en'], NA: ['en', 'en'],
};

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m))
  .replace(/<[^>]+>/g, '').trim();
const tag = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml); return m ? m[1] : ''; };

/** Turns an RSS document into [{ title, url, domain, seenAt }], newest first, without duplicates. */
export function mapRss(xml, limit = 8) {
  const out = [];
  const seen = new Set();
  for (const m of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const source = decode(tag(it, 'source'));
    let title = decode(tag(it, 'title'));
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const url = decode(tag(it, 'link'));
    if (!title || !/^https?:\/\//.test(url)) continue;
    const key = title.toLowerCase().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    const srcUrl = /<source[^>]*url="([^"]+)"/.exec(it)?.[1] || '';
    const d = new Date(decode(tag(it, 'pubDate')));
    out.push({ title: title.slice(0, 300), url, domain: (source || srcUrl.replace(/^https?:\/\/(www\.)?/, '')).slice(0, 100), seenAt: Number.isNaN(d.getTime()) ? null : d.toISOString() });
  }
  return out.sort((a, b) => String(b.seenAt).localeCompare(String(a.seenAt))).slice(0, limit);
}

export async function fetchGoogleNews(name, iso2, { log, target } = {}) {
  if (!name) throw new SourceError('No country name');
  const ed = EDITIONS[String(iso2 || '').toUpperCase()];
  if (ed) {
    const [hl, lang] = ed;
    const gl = iso2.toUpperCase();
    const xml = await fetchText(`${BASE()}/rss?hl=${hl}&gl=${gl}&ceid=${gl}:${lang}`, { source: 'googlenews', target, log, timeoutMs: 12000, accept: 'application/rss+xml, text/xml' });
    const articles = mapRss(xml);
    if (articles.length) return { scope: 'local', articles };
  }
  const xml = await fetchText(`${BASE()}/rss/search?q=${encodeURIComponent(`"${name}" when:3d`)}&hl=en-US&gl=US&ceid=US:en`, { source: 'googlenews', target, log, timeoutMs: 12000, accept: 'application/rss+xml, text/xml' });
  return { scope: 'mentions', articles: mapRss(xml) };
}
