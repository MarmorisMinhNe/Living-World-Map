import { closeDb, db } from '../src/db.js';
import { refreshAll } from '../src/services/refresh.js';

/* Same job as the daily Vercel Cron, for running by hand. Pass --force to refresh everything now. */
const result = await refreshAll(db(), { force: process.argv.includes('--force'), log: (line) => console.log(line) });
console.log('\nSummary:');
console.log(JSON.stringify(result, null, 2));
await closeDb();
