import { fetchJSON, SourceError } from './http.js';

/*
 * Facts about a capital city from Wikipedia (summary, photo, link) and Wikidata (population, elevation,
 * area, founding year). Both are free and need no key. Wikidata is optional: if it fails we still have the summary.
 */
const WIKI = () => process.env.WIKIPEDIA_URL || 'https://en.wikipedia.org';
const WIKIDATA = () => process.env.WIKIDATA_URL || 'https://www.wikidata.org';

const RAD = Math.PI / 180;
/** Great-circle distance in km between two [lat, lon] points. */
export function kmBetween(a, b) {
  const dφ = (b[0] - a[0]) * RAD, dλ = (b[1] - a[1]) * RAD;
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dλ / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const title = (s) => encodeURIComponent(String(s).replace(/ /g, '_'));

/**
 * Finds the Wikipedia article for a capital. Many capital names are shared (Kingston, Victoria, Georgetown),
 * so a page only counts if it isn't a disambiguation page and, when it has coordinates, they lie near the
 * capital we know.
 */
async function findSummary(capital, country, capitalLL, opts) {
  const tries = [...new Set([capital, `${capital}, ${country}`, `${capital} (city)`])];
  let lastErr = null;
  for (const t of tries) {
    try {
      const s = await fetchJSON(`${WIKI()}/api/rest_v1/page/summary/${title(t)}?redirect=true`, { ...opts, source: 'wikipedia', timeoutMs: 10000 });
      if (s.type === 'disambiguation') continue;
      const ll = s.coordinates ? [s.coordinates.lat, s.coordinates.lon] : null;
      if (ll && capitalLL && kmBetween(ll, capitalLL) > 150) continue;
      return s;
    } catch (err) {
      lastErr = err;
      if (err.status !== 404) throw err; // the site is unreachable: no point trying other titles
    }
  }
  throw lastErr || new SourceError(`Wikipedia has no article for ${capital}`, 404);
}

/* Wikidata units, converted to km² or metres */
const AREA_UNITS = { Q712226: 1, Q25343: 1e-6, Q35852: 0.01, Q232291: 2.589988, Q81292: 0.004046856 };
const LENGTH_UNITS = { Q11573: 1, Q3710: 0.3048 };
const unitId = (u) => String(u || '').split('/').pop();

/** The best statement of a claim list: preferred rank first, then the latest "point in time". */
function best(claims = []) {
  const usable = claims.filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue);
  const when = (c) => c.qualifiers?.P585?.[0]?.datavalue?.value?.time || '';
  return usable.sort((a, b) => (b.rank === 'preferred') - (a.rank === 'preferred') || when(b).localeCompare(when(a)))[0] || null;
}

/** Turns Wikidata claims into { population, populationYear, elevationM, areaKm2, founded }. */
export function mapClaims(claims = {}) {
  const out = {};
  const pop = best(claims.P1082);
  if (pop) {
    out.population = Math.round(Number(pop.mainsnak.datavalue.value.amount));
    const t = pop.qualifiers?.P585?.[0]?.datavalue?.value?.time;
    if (t) out.populationYear = Number(t.slice(1, 5));
  }
  const el = best(claims.P2044);
  if (el) {
    const v = el.mainsnak.datavalue.value, k = LENGTH_UNITS[unitId(v.unit)];
    if (k) out.elevationM = Math.round(Number(v.amount) * k);
  }
  const ar = best(claims.P2046);
  if (ar) {
    const v = ar.mainsnak.datavalue.value, k = AREA_UNITS[unitId(v.unit)];
    if (k) out.areaKm2 = Math.round(Number(v.amount) * k * 10) / 10;
  }
  const inc = best(claims.P571);
  if (inc) {
    const m = /^([+-])0*(\d+)-/.exec(inc.mainsnak.datavalue.value.time || '');
    if (m) { const y = Number(m[2]); out.founded = m[1] === '-' ? `${y} BC` : String(y); }
  }
  for (const k of Object.keys(out)) if (out[k] === null || Number.isNaN(out[k])) delete out[k];
  return out;
}

async function fetchClaims(qid, opts) {
  const props = ['P1082', 'P2044', 'P2046', 'P571'];
  const results = await Promise.allSettled(props.map((p) => fetchJSON(
    `${WIKIDATA()}/w/api.php?action=wbgetclaims&format=json&entity=${encodeURIComponent(qid)}&property=${p}`,
    { ...opts, source: 'wikidata', timeoutMs: 10000 },
  )));
  const claims = {};
  results.forEach((r, i) => { if (r.status === 'fulfilled' && r.value?.claims?.[props[i]]) claims[props[i]] = r.value.claims[props[i]]; });
  return mapClaims(claims);
}

/** Everything we show about a capital. Throws if Wikipedia can't be reached. */
export async function fetchCapitalInfo(capital, country, capitalLL, opts = {}) {
  const s = await findSummary(capital, country, capitalLL, opts);
  const facts = s.wikibase_item && /^Q\d+$/.test(s.wikibase_item) ? await fetchClaims(s.wikibase_item, opts).catch(() => ({})) : {};
  const https = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);
  return {
    title: s.title || capital,
    description: s.description || null,
    extract: s.extract || null,
    image: s.thumbnail?.source ? { url: https(s.thumbnail.source), width: s.thumbnail.width, height: s.thumbnail.height } : null,
    url: https(s.content_urls?.desktop?.page),
    ...facts,
  };
}
