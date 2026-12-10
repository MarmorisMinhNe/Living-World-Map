import { fetchJSON, SourceError } from './http.js';

const BASE = () => process.env.OPEN_METEO_URL || 'https://api.open-meteo.com/v1';

export async function fetchCurrentWeather(lat, lon, { log, target } = {}) {
  const url = `${BASE()}/forecast?latitude=${lat}&longitude=${lon}`
    + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,is_day'
    + '&wind_speed_unit=kmh&timezone=auto';
  const j = await fetchJSON(url, { source: 'openmeteo', target, log, timeoutMs: 10000 });
  if (!j || !j.current) throw new SourceError('Open-Meteo returned no current weather');
  return mapWeather(j);
}

export function mapWeather(j) {
  const c = j.current || {};
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    observed_at: c.time || null,
    temperature_c: n(c.temperature_2m),
    feels_like_c: n(c.apparent_temperature),
    humidity_pct: n(c.relative_humidity_2m),
    wind_kmh: n(c.wind_speed_10m),
    weather_code: n(c.weather_code),
    is_day: c.is_day === undefined ? null : c.is_day === 1,
    utc_offset_sec: n(j.utc_offset_seconds),
    timezone: j.timezone || null,
  };
}
