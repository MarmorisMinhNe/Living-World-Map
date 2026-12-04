import knexFactory from 'knex';
import { fileURLToPath } from 'node:url';

/**
 * One shared Knex instance for the whole app.
 *
 * Connection comes from DATABASE_URL (mysql://user:pass@host:3306/db), or from the TIDB_HOST, TIDB_PORT,
 * TIDB_USER, TIDB_PASSWORD and TIDB_DATABASE variables that TiDB Cloud's Vercel integration adds. Set DB_SSL=true for
 * hosted databases that require TLS (TiDB Cloud, Aiven, PlanetScale do).
 *
 * The pool is kept small because on Vercel every function instance opens its own pool.
 */
let instance = null;

export function connectionConfig(env = process.env) {
  let conn;
  if (env.DATABASE_URL) {
    const u = new URL(env.DATABASE_URL);
    conn = { host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.replace(/^\//, '') };
  } else if (env.TIDB_HOST) {
    /* what TiDB Cloud's Vercel integration adds when its framework is set to "General" */
    conn = { host: env.TIDB_HOST, port: Number(env.TIDB_PORT || 4000), user: env.TIDB_USER, password: env.TIDB_PASSWORD, database: env.TIDB_DATABASE };
  } else {
    throw new Error('No database set. Put DATABASE_URL (or TiDB Cloud\'s TIDB_HOST, TIDB_PORT, TIDB_USER, TIDB_PASSWORD, TIDB_DATABASE) in .env.');
  }
  Object.assign(conn, { timezone: 'Z', dateStrings: false, supportBigNumbers: true, bigNumberStrings: false });
  /* TLS: asked for with DB_SSL=true, and always on for TiDB Cloud, which refuses plain connections */
  const ssl = String(env.DB_SSL || '').toLowerCase();
  if (ssl === 'true' || (ssl !== 'false' && /tidbcloud\.com$/i.test(conn.host))) {
    conn.ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };
  }
  return conn;
}

export function db() {
  if (!instance) {
    instance = knexFactory({
      client: 'mysql2',
      connection: connectionConfig(),
      pool: { min: 0, max: Number(process.env.DB_POOL_MAX || 4) },
      migrations: { directory: fileURLToPath(new URL('../db/migrations', import.meta.url)), loadExtensions: ['.js'] },
    });
  }
  return instance;
}

export async function closeDb() {
  if (instance) {
    await instance.destroy();
    instance = null;
  }
}
