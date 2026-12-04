/**
 * Fetch JSON from an outside source with a timeout, and log every call to source_fetches.
 * `log` is optional so the source modules can be unit-tested without a database.
 */
export class SourceError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status ?? null;
  }
}

/** Fetch text from an outside source with a timeout, logging the call. */
export async function fetchText(url, { timeoutMs = 15000, source = 'unknown', target = 'all', log, accept = '*/*' } = {}) {
  const started = new Date();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let status = null;
  try {
    const res = await fetch(url, { signal: ac.signal, headers: { accept, 'user-agent': 'LivingWorldMap/1.0' } });
    status = res.status;
    if (!res.ok) throw new SourceError(`${source} answered HTTP ${res.status}`, res.status);
    const text = await res.text();
    await log?.({ source, target, ok: true, http_status: status, error: null, duration_ms: Date.now() - started, started_at: started });
    return text;
  } catch (err) {
    /* Node's fetch says only "fetch failed"; the real reason (DNS, refused, TLS, reset) is in err.cause */
    const cause = err.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
    const message = err.name === 'AbortError' ? `${source} timed out after ${timeoutMs} ms` : `${String(err.message || err)}${cause}`;
    await log?.({ source, target, ok: false, http_status: status, error: message.slice(0, 500), duration_ms: Date.now() - started, started_at: started });
    throw err instanceof SourceError ? err : new SourceError(message, status);
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch JSON. Some sources answer with a plain-text message instead (GDELT does when busy): report that text. */
export async function fetchJSON(url, opts = {}) {
  const text = await fetchText(url, { accept: 'application/json', ...opts });
  try { return JSON.parse(text); } catch { throw new SourceError(`${opts.source || 'source'} did not send JSON: ${text.trim().slice(0, 160) || 'empty reply'}`); }
}

/** Logger that writes to source_fetches, never throwing (a failed log must not break a request). */
export function dbLogger(knex) {
  return async (row) => {
    try { await knex('source_fetches').insert(row); } catch { /* ignore */ }
  };
}
