import knexFactory from 'knex';
import { fileURLToPath } from 'node:url';

/**
 * One shared Knex instance for the whole app.
 *
 * Connection comes from DATABASE_URL (mysql://user:pass@host:3306/db), which is what
 * TiDB Cloud's Vercel integration and most MySQL hosts give you. Set DB_SSL=true for
 * hosted databases that require TLS (TiDB Cloud, Aiven, PlanetScale do).
 *
 * The pool is kept small because on Vercel every function instance opens its own pool.
 */
let instance = null;

export function connectionConfig(env = process.env) {
  const url = env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  const u = new URL(url);
  const conn = {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    timezone: 'Z',
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
  };
  if (String(env.DB_SSL || '').toLowerCase() === 'true') {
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
