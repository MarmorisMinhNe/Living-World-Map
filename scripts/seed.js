import { closeDb, db } from '../src/db.js';
import { refreshAll } from '../src/services/refresh.js';

/* First full load: create tables, then pull every source once. Safe to run again. */
await db().migrate.latest();
console.log('Tables ready. Loading country facts, statistics and exchange rates (about a minute)…');
const result = await refreshAll(db(), { force: true, log: (line) => console.log(line) });
console.log('\nSummary:');
console.log(JSON.stringify(result, null, 2));
await closeDb();
