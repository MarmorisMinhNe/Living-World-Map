/*
 * Writes client/src/data/shape-regions.json: which region each shape on the globe belongs to.
 * The loading animation uses it to colour the countries before /api/countries has answered.
 * Run it again only if the map shapes or data/countries-fallback.json change:  node scripts/build-regions.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const countries = read('../data/countries-fallback.json');
const byId = new Map(countries.filter((c) => c.id).map((c) => [c.id, c]));
const byName = new Map(countries.map((c) => [c.n.toLowerCase(), c]));
const out = {};
for (const g of read('../client/public/maps/countries-110m.json').objects.countries.geometries) {
  const c = byId.get(g.id) || byName.get(g.properties.name.toLowerCase());
  if (c?.r) (out[c.r] ??= []).push(g.id || g.properties.name);
}
writeFileSync(new URL('../client/src/data/shape-regions.json', import.meta.url), `${JSON.stringify(out)}\n`);
