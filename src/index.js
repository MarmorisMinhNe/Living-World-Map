import express from 'express';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './routes/api.js';

/*
 * Express app. On Vercel this file is picked up automatically (src/index.js) and runs as one
 * Vercel Function; the built frontend in public/ is served by Vercel's CDN.
 * Locally, `npm start` serves both the API and the built frontend on one port.
 */
const app = express();
app.disable('x-powered-by');
app.use('/api', apiRouter());

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain && !process.env.VERCEL) {
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => console.log(`API ready on http://localhost:${port}`));
}

export default app;
