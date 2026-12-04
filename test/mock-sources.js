import http from 'node:http';
import fallback from '../data/countries-fallback.json' with { type: 'json' };

/**
 * A local stand-in for REST Countries, World Bank, Open-Meteo and ExchangeRate-API, answering in each
 * service's documented response format. Used by the tests, and for trying the app offline:
 *   node test/mock-sources.js   then set the *_URL variables printed on start.
 * `fail` lets a test switch a source off: fail.restcountries = true, etc.
 */
export function startMockSources({ port = 0 } = {}) {
  const fail = {};
  const calls = [];
  const restCountry = (f) => ({
    cca3: f.c3, cca2: f.c2, ccn3: f.id || undefined,
    name: { common: f.n, official: f.o },
    capital: f.cap, capitalInfo: f.cll ? { latlng: f.cll } : f.ll ? { latlng: [f.ll[0] + 0.5, f.ll[1] + 0.5] } : {},
    region: f.r, subregion: f.s, area: f.a, population: Math.round(1e6 + (f.a || 0) * 37),
    languages: Object.fromEntries((f.l || []).map((l, i) => [`l${i}`, l])),
    currencies: Object.fromEntries((f.cur || []).map(([c, n, s]) => [c, { name: n, symbol: s }])),
    flags: { svg: `https://flagcdn.com/${String(f.c2).toLowerCase()}.svg`, png: '' }, flag: f.f,
    idd: { root: f.cc ? f.cc.slice(0, 2) : '', suffixes: f.cc ? [f.cc.slice(2)] : [] },
    unMember: f.un, independent: f.ind, landlocked: f.lk, car: { side: f.c3 === 'GBR' ? 'left' : 'right', signs: [] },
    timezones: ['UTC+07:00'], borders: f.b, latlng: f.ll,
  });
  const pick = (o, fields) => Object.fromEntries(fields.filter((k) => k in o).map((k) => [k, o[k]]));
  const wbValue = { 'SP.POP.TOTL': 1e7, 'NY.GDP.MKTP.CD': 4e11, 'NY.GDP.PCAP.CD': 4282.1, 'SP.DYN.LE00.IN': 74.6, 'FP.CPI.TOTL.ZG': 3.6, 'SP.URB.TOTL.IN.ZS': 39.5 };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    calls.push(u.pathname + u.search);
    let m;
    if (u.pathname === '/rc/all') {
      if (fail.restcountries) return send(503, { message: 'down' });
      const fields = (u.searchParams.get('fields') || '').split(',');
      if (fields.length > 10) return send(400, { message: 'too many fields' });
      return send(200, fallback.map((f) => pick(restCountry(f), fields)));
    }
    if ((m = u.pathname.match(/^\/wb\/country\/all\/indicator\/([^/]+)$/))) {
      if (fail.worldbank) return send(502, {});
      const code = m[1];
      const per = Number(u.searchParams.get('per_page') || 50);
      const page = Number(u.searchParams.get('page') || 1);
      const latest = [{ countryiso3code: 'WLD', date: '2024', value: 1 }, { countryiso3code: 'XKX', date: '2024', value: 1.7e6 },
        ...fallback.filter((f) => f.c3 !== 'UNK' && f.c3 !== 'ATA').map((f, i) => ({ countryiso3code: f.c3, date: i % 7 === 0 ? '2023' : '2024', value: code === 'NY.GDP.MKTP.CD' && f.c3 === 'PRK' ? null : wbValue[code] * (1 + (i % 5) / 10) }))];
      /* ?date=2000:2026 asks for history: give each country a gently changing series up to its latest value */
      const range = /^(\d{4}):(\d{4})$/.exec(u.searchParams.get('date') || '');
      const all = !range ? latest : latest.flatMap((r, i) => {
        const out = [];
        for (let y = +range[1]; y <= +r.date; y++) {
          const back = +r.date - y;
          out.push({ ...r, date: String(y), value: r.value == null ? null : r.value * (1 - back * 0.012 * (1 + (i % 3))) + (back ? Math.sin(y + i) * r.value * 0.01 : 0) });
        }
        return out;
      });
      const pages = Math.ceil(all.length / per);
      return send(200, [{ page, pages, per_page: per, total: all.length }, all.slice((page - 1) * per, page * per)]);
    }
    if (u.pathname === '/gn/rss' || u.pathname === '/gn/rss/search') {
      if (fail.googlenews) { req.socket.destroy(); return; }
      const local = u.pathname === '/gn/rss';
      if (local && u.searchParams.get('gl') !== 'VN') return send(200, {});
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      return res.end(`<?xml version="1.0"?><rss><channel><title>News</title>
        <item><title>Tin n&#243;ng h&#244;m nay &amp; mai - VnExpress</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Fri, 04 Dec 2026 08:10:00 GMT</pubDate><source url="https://vnexpress.net">VnExpress</source></item>
        <item><title><![CDATA[Second story about ${local ? 'Vietnam' : u.searchParams.get('q')}]]> - Tuoi Tre</title><link>https://news.google.com/rss/articles/def</link><pubDate>Fri, 04 Dec 2026 07:00:00 GMT</pubDate><source url="https://tuoitre.vn">Tuoi Tre</source></item>
        <item><title>Bad</title><link>javascript:alert(1)</link></item>
      </channel></rss>`);
    }
    if (u.pathname.startsWith('/wp/api/rest_v1/page/summary/')) {
      if (fail.wikipedia) { req.socket.destroy(); return; }
      const t = decodeURIComponent(u.pathname.split('/').pop()).replace(/_/g, ' ');
      if (t === 'Hanoi') return send(200, { type: 'standard', title: 'Hanoi', description: 'Capital city of Vietnam', extract: 'Hanoi is the capital of Vietnam.', wikibase_item: 'Q1858',
        coordinates: { lat: 21.0285, lon: 105.8542 }, thumbnail: { source: 'https://upload.wikimedia.org/hanoi.jpg', width: 320, height: 213 }, content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Hanoi' } } });
      /* "Bangkok" is far from Thailand's capital in this mock, so the city must be found by its second title */
      if (t === 'Bangkok') return send(200, { type: 'standard', title: 'Bangkok (band)', coordinates: { lat: 51.5, lon: -0.1 } });
      if (t === 'Bangkok, Thailand') return send(200, { type: 'standard', title: 'Bangkok', extract: 'Bangkok is the capital of Thailand.', coordinates: { lat: 13.75, lon: 100.5 } });
      return send(404, { type: 'not_found' });
    }
    if (u.pathname === '/wd/w/api.php') {
      const p = u.searchParams.get('property');
      const q = (amount, unit, time) => ({ rank: 'normal', mainsnak: { datavalue: { value: { amount, unit: `http://www.wikidata.org/entity/${unit}` } } }, ...(time ? { qualifiers: { P585: [{ datavalue: { value: { time } } }] } } : {}) });
      const claims = {
        P1082: [q('+7500000', 'Q199', '+2015-00-00T00:00:00Z'), q('+8435700', 'Q199', '+2019-00-00T00:00:00Z')],
        P2044: [q('+19', 'Q11573')],
        P2046: [q('+3358.6', 'Q712226')],
        P571: [{ rank: 'normal', mainsnak: { datavalue: { value: { time: '+1010-00-00T00:00:00Z' } } } }],
      };
      return send(200, { claims: claims[p] ? { [p]: claims[p] } : {} });
    }
    if (u.pathname === '/gd') {
      if (fail.gdelt) { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('Please limit requests to one every 5 seconds.'); }
      const q = u.searchParams.get('query') || '';
      if (q.startsWith('sourcecountry:') && q !== 'sourcecountry:vietnam') return send(200, {});
      return send(200, { articles: [
        { url: 'https://vnexpress.net/a', title: 'First headline', seendate: '20261204T081500Z', domain: 'vnexpress.net', language: 'Vietnamese' },
        { url: 'https://vnexpress.net/a2', title: 'First headline', seendate: '20261204T081500Z', domain: 'vnexpress.net', language: 'Vietnamese' },
        { url: 'javascript:alert(1)', title: 'Bad link', seendate: '20261204T081500Z' },
        { url: 'https://tuoitre.vn/b', title: `Second about ${q}`, seendate: '20261204T070000Z', domain: 'tuoitre.vn', language: 'Vietnamese' },
      ] });
    }
    if (u.pathname === '/om/forecast') {
      if (fail.openmeteo) return send(500, { error: true });
      return send(200, { utc_offset_seconds: 25200, timezone: 'Asia/Bangkok', current_units: { wind_speed_10m: 'km/h' },
        current: { time: '2026-12-04T13:45', temperature_2m: 24.3, relative_humidity_2m: 78, apparent_temperature: 25.1, weather_code: 2, wind_speed_10m: 9.4, is_day: 1 } });
    }
    if (u.pathname === '/fx') {
      if (fail.rates) return send(500, {});
      return send(200, { result: 'success', base_code: 'USD', time_last_update_unix: 1796342400, time_last_update_utc: 'Fri, 04 Dec 2026 00:00:00 +0000', rates: { USD: 1, VND: 25410.5, EUR: 0.92, JPY: 151.2, GBP: 0.78 } });
    }
    send(404, { message: 'unknown mock route' });
  });

  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    resolve({
      fail, calls,
      env: { REST_COUNTRIES_URL: `${base}/rc`, WORLD_BANK_URL: `${base}/wb`, OPEN_METEO_URL: `${base}/om`, RATES_URL: `${base}/fx`, GDELT_URL: `${base}/gd`, GOOGLE_NEWS_URL: `${base}/gn`, WIKIPEDIA_URL: `${base}/wp`, WIKIDATA_URL: `${base}/wd` },
      close: () => new Promise((r) => server.close(r)),
    });
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = await startMockSources({ port: Number(process.env.MOCK_PORT || 4010) });
  console.log('Mock sources running. Use:');
  for (const [k, v] of Object.entries(m.env)) console.log(`${k}=${v}`);
}
