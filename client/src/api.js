/** Calls to our own server. The browser never talks to the outside data sources directly. */
export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function get(path, { timeoutMs = 15000 } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(path, { signal: ac.signal, headers: { accept: 'application/json' } });
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) throw new ApiError(body?.message || `Server answered ${res.status}`, res.status, body?.error);
    return body;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(err.name === 'AbortError' ? 'The server took too long to answer.' : 'Could not reach the server.', 0, 'network');
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  countries: () => get('/api/countries?v=4').then((b) => b.countries),
  profile: (iso3) => get(`/api/countries/${encodeURIComponent(iso3)}`),
  history: (iso3) => get(`/api/countries/${encodeURIComponent(iso3)}/history`),
  news: (iso3) => get(`/api/countries/${encodeURIComponent(iso3)}/news`, { timeoutMs: 60000 }),
  statHistory: (key) => get(`/api/stats/${encodeURIComponent(key)}/history`),
  capital: (iso3) => get(`/api/countries/${encodeURIComponent(iso3)}/capital`, { timeoutMs: 30000 }),
  weather: (iso3) => get(`/api/countries/${encodeURIComponent(iso3)}/weather`).then((b) => b.weather),
};
