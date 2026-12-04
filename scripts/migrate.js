import { closeDb, db } from '../src/db.js';

const [batch, done] = await db().migrate.latest();
console.log(done.length ? `Migrations run (batch ${batch}): ${done.join(', ')}` : 'Database already up to date.');
await closeDb();
