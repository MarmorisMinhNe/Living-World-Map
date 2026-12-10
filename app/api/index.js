/*
 * The whole API as one Vercel Function. vercel.json sends every /api/... request here, and the Express app
 * in src/index.js routes it as usual. The website itself is static files in dist/, served by Vercel's CDN.
 */
import app from '../src/index.js';

export default app;
