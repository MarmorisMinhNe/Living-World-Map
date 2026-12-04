import { fetchJSON, SourceError } from './http.js';

const BASE = () => process.env.WORLD_BANK_URL || 'https://api.worldbank.org/v2';

/* The World Bank uses a few codes that differ from ISO / REST Countries. */
const WB_TO_ISO = { XKX: 'UNK' };
const ISO_TO_WB = Object.fromEntries(Object.entries(WB_TO_ISO).map(([a, b]) => [b, a]));
export const toWorldBankCode = (iso3) => ISO_TO_WB[iso3] || iso3;

/** Turns World Bank API rows into { iso3, year, value }, dropping empty values and regional aggregates later. */
export function mapRows(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) {
    if (!r || r.value === null || r.value === undefined) continue;
    const code = r.countryiso3code || r.country?.id;
    const year = Number(r.date);
    const value = Number(r.value);
    if (!code || code.length !== 3 || !Number.isFinite(year) || !Number.isFinite(value)) continue;
    out.push({ iso3: WB_TO_ISO[code] || code, year, value });
  }
  return out;
}

/**
 * One indicator for every country, in one call (paged if needed).
 * By default: the last 5 years (catches late revisions). With `fromYear`: every year from then on, for trend charts.
 * Aggregates such as WLD (world) come back too; the caller keeps only codes it knows.
 */
export async function fetchIndicatorAllCountries(indicatorCode, { log, fromYear } = {}) {
  const range = fromYear ? `date=${fromYear}:${new Date().getUTCFullYear()}` : 'mrv=5';
  const url = (page) => `${BASE()}/country/all/indicator/${encodeURIComponent(indicatorCode)}?format=json&${range}&per_page=1000&page=${page}`;
  /* The World Bank is sometimes slow for a moment: give each page up to 45 s, and two more tries if it times out. */
  const get = async (page) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fetchJSON(url(page), { source: 'worldbank', target: 'all', log, timeoutMs: 45000 });
      } catch (err) {
        if (attempt >= 3 || !/timed out/.test(err.message)) throw err; // only a slow answer is worth another try
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
  };
  const first = await get(1);
  if (!Array.isArray(first) || first[0]?.message) {
    throw new SourceError(`World Bank error for ${indicatorCode}: ${JSON.stringify(first?.[0]?.message ?? first).slice(0, 200)}`);
  }
  let rows = mapRows(first[1]);
  const pages = Number(first[0]?.pages || 1);
  for (let p = 2; p <= Math.min(pages, 40); p++) {
    const next = await get(p);
    rows = rows.concat(mapRows(next?.[1]));
  }
  return rows;
}
