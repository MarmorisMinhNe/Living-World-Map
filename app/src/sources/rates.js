import { fetchJSON, SourceError } from './http.js';

const URL_ = () => process.env.RATES_URL || 'https://open.er-api.com/v6/latest/USD';

/** Today's rates against the US dollar. Returns { asOfDate: 'YYYY-MM-DD', rates: { VND: 25400, ... } }. */
export async function fetchUsdRates({ log } = {}) {
  const j = await fetchJSON(URL_(), { source: 'rates', log });
  return mapRates(j);
}

export function mapRates(j) {
  if (!j || j.result === 'error' || !j.rates || typeof j.rates !== 'object') {
    throw new SourceError(`Exchange rate source error: ${j?.['error-type'] || 'no rates'}`);
  }
  const t = Number(j.time_last_update_unix);
  const asOf = Number.isFinite(t) && t > 0 ? new Date(t * 1000) : new Date(j.time_last_update_utc || Date.now());
  const rates = {};
  for (const [code, v] of Object.entries(j.rates)) {
    if (/^[A-Z]{3}$/.test(code) && Number.isFinite(Number(v)) && Number(v) > 0) rates[code] = Number(v);
  }
  return { asOfDate: asOf.toISOString().slice(0, 10), rates };
}
