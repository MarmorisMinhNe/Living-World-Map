import { describe, expect, it } from 'vitest';
import spec from '../client/public/openapi.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };
import { apiRouter } from '../src/routes/api.js';

/* Keeps the docs page honest: every API route is described in openapi.json, and nothing else is. */
describe('openapi.json', () => {
  it('describes exactly the routes the server has', () => {
    const routes = apiRouter().stack.filter((l) => l.route)
      .flatMap((l) => Object.keys(l.route.methods).map((m) => `${m} /api${l.route.path.replace(/:(\w+)/g, '{$1}')}`));
    const documented = Object.entries(spec.paths).flatMap(([path, ops]) => Object.keys(ops).map((m) => `${m} ${path}`));
    expect(documented.sort()).toEqual(routes.sort());
  });

  it('has the same version as package.json', () => {
    expect(spec.info.version).toBe(pkg.version);
  });
});
