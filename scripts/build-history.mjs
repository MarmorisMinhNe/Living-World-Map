/*
 * Builds the border data for History mode: client/public/history/<empire>-borders.json.
 *
 * Source: Cliopatria, Seshat Global History Databank (CC BY 4.0), one GeoJSON of about 1,600 polities from
 * 3400 BC to 2024. Each row is one polity's shape for a range of years (FromYear to ToYear), so we get a new
 * shape every time a border changed, not one per century.
 *
 * For each empire this keeps only its own rows, simplifies the shapes (about 4 km detail), and works out
 * how much of each of today's countries (Terra's countries-50m.json) every shape covers. The site turns
 * those shares into ranges ("10-25% of Germany") and multiplies them by today's live population.
 *
 * Run once: node scripts/build-history.mjs            (downloads Cliopatria into .cache/history the first time)
 *       or: node scripts/build-history.mjs <path to cliopatria.geojson>
 *  one only: node scripts/build-history.mjs --only greece
 * The words, eras and events are not made here: they are hand-written in client/src/history/rome.js and greece.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as topojson from 'topojson-client';
import { geoArea } from 'd3';
import { bboxOf, coverShares, areaOf, polygonsOf, simplifyShape, toEqualArea } from './history-geo.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(root, '.cache/history');
const outDir = path.join(root, 'client/public/history');
const CLIO_ZIP = 'https://raw.githubusercontent.com/Seshat-Global-History-Databank/cliopatria/main/cliopatria.geojson.zip';

/* Which Cliopatria rows make up each empire, and how each row is labelled on the site. */
const EMPIRES = {
  rome: {
    rows: {
      'Roman Kingdom': { label: 'Roman Kingdom' },
      'Roman Republic': { label: 'Roman Republic' },
      'Roman Empire': { label: 'Roman Empire' },
      'Western Roman Empire': { label: 'Western Roman Empire', side: 'west' },
      'Eastern Roman Empire': { label: 'Eastern Roman Empire', side: 'east' },
      'Byzantine Empire': { label: 'Eastern Roman (Byzantine) Empire', side: 'east' },
    },
    from: -753, to: 1453,
    /* after the West falls, the epilogue only needs a rough shape */
    detail: (row) => (row.FromYear > 476 ? 0.06 : 0.035),
  },
  /* Greece was never one state: the "Greek world" (palaces, then city-states and colonies), then Alexander's
     empire and the kingdoms his generals split it into, and at the very end independent Greece (1822). */
  greece: {
    rows: {
      'Minoan civilization': { label: 'Minoan Crete' },
      'Mycenaean Greece': { label: 'Mycenaean Greece' },
      'Greek Dark Ages': { label: 'Greek world (Dark Age)' },
      'Greek City-States': { label: 'Greek city-states and colonies' },
      'Greek Colonies': { label: 'Greek city-states and colonies' },
      'Macedonian Empire': { label: 'Kingdom of Macedon' },
      'Kingdom of Lysimachus': { label: 'Kingdom of Lysimachus' },
      'Antigonid Dynasty': { label: 'Antigonid Macedon' },
      'Antigonid Macedonia': { label: 'Antigonid Macedon' },
      'Ptolemaic Kingdom': { label: 'Ptolemaic Egypt' },
      'Seleucid Empire': { label: 'Seleucid Empire' },
      'Kingdom of Pergamon': { label: 'Kingdom of Pergamon' },
      'Greco-Bactrian Kingdom': { label: 'Greco-Bactrian Kingdom' },
      'Indo-Greeks': { label: 'Indo-Greek kingdoms' },
      'First Hellenic Republic': { label: 'Independent Greece' },
    },
    from: -1600, to: 1830,
    detail: (row) => (row.Area > 1e6 ? 0.05 : 0.02),
    /* Cliopatria files Alexander's conquests of 331-324 BC under "Ptolemaic Kingdom"; on the site that is Alexander's empire */
    relabel: (p) => ((p.Name === 'Macedonian Empire' && p.FromYear >= -337 && p.ToYear <= -302) || (p.Name === 'Ptolemaic Kingdom' && p.ToYear < -323) ? "Alexander's empire" : null),
  },
};

async function cliopatria() {
  const arg = process.argv[2];
  if (arg && !arg.startsWith('--')) return arg;
  fs.mkdirSync(cache, { recursive: true });
  const file = path.join(cache, 'cliopatria.geojson');
  if (fs.existsSync(file)) return file;
  const zip = path.join(cache, 'cliopatria.geojson.zip');
  console.log('downloading', CLIO_ZIP);
  const res = await fetch(CLIO_ZIP);
  if (!res.ok) throw new Error(`Cliopatria download failed: HTTP ${res.status}`);
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  execFileSync('unzip', ['-o', '-q', zip, '-d', cache]);
  return file;
}

function modernCountries() {
  const topo = JSON.parse(fs.readFileSync(path.join(root, 'client/public/maps/countries-50m.json'), 'utf8'));
  return topojson.feature(topo, topo.objects.countries).features
    .filter((f) => f.id !== '010')
    .map((f) => {
      const polys = toEqualArea(polygonsOf(f.geometry));
      return { id: f.id || f.properties.name, name: f.properties.name, polys, box: bboxOf(polys), area: areaOf(polys) };
    });
}

async function main() {
  const file = await cliopatria();
  console.log('reading', file);
  const all = JSON.parse(fs.readFileSync(file, 'utf8')).features;
  const countries = modernCountries();
  fs.mkdirSync(outDir, { recursive: true });

  /* node scripts/build-history.mjs [file] --only greece   builds one empire and leaves the others' files alone */
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  for (const [id, E] of Object.entries(EMPIRES)) {
    if (only && id !== only) continue;
    const rows = all.filter((f) => f.properties.Type === 'POLITY' && E.rows[f.properties.Name] && f.properties.ToYear >= E.from && f.properties.FromYear <= E.to)
      .sort((a, b) => a.properties.FromYear - b.properties.FromYear);
    console.log(`${id}: ${rows.length} rows`);

    /* one shape per row, each with its cover of today's countries */
    const shapes = [];
    for (const [i, row] of rows.entries()) {
      const p = row.properties;
      const geometry = simplifyShape(row.geometry, E.detail(p), 0.004);
      if (!geometry) continue;
      /* d3 draws on a sphere, where a ring's direction says which side is inside: a ring that seems to cover
         more than half the Earth is turned round, or the empire would be drawn as everything except itself */
      geometry.coordinates = geometry.coordinates.map((poly) => (geoArea({ type: 'Polygon', coordinates: poly }) > 2 * Math.PI ? poly.map((ring) => ring.slice().reverse()) : poly));
      const cover = coverShares(geometry, countries, 0.0005);
      shapes.push({ name: E.relabel?.(p) || E.rows[p.Name].label, side: E.rows[p.Name].side || null, from: p.FromYear, to: p.ToYear, area: Math.round(p.Area / 1000) * 1000, wiki: p.Wikipedia || null, cover, geometry });
      if (i % 20 === 0) console.log(`  ${i}/${rows.length}`);
    }

    /* snapshots: the years between any two border changes, with the shapes that hold for all of them */
    const cuts = [...new Set(shapes.flatMap((s) => [s.from, s.to + 1]))].sort((a, b) => a - b);
    const snapshots = [];
    for (let k = 0; k < cuts.length - 1; k++) {
      const from = cuts[k], to = cuts[k + 1] - 1;
      const idx = shapes.map((s, i) => (s.from <= from && s.to >= to ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) continue;
      const cover = {};
      for (const i of idx) for (const [c, v] of Object.entries(shapes[i].cover)) cover[c] = Math.min(1, Math.round(((cover[c] || 0) + v) * 1000) / 1000);
      snapshots.push({ from, to, shapes: idx, area: idx.reduce((t, i) => t + shapes[i].area, 0), cover });
    }

    const out = {
      empire: id,
      source: { name: 'Cliopatria, Seshat Global History Databank', license: 'CC BY 4.0', url: 'https://github.com/Seshat-Global-History-Databank/cliopatria' },
      built: new Date().toISOString().slice(0, 10),
      shapes: shapes.map(({ cover, ...s }) => s),
      snapshots,
    };
    const dest = path.join(outDir, `${id}-borders.json`);
    fs.writeFileSync(dest, JSON.stringify(out));
    console.log(`wrote ${path.relative(root, dest)}: ${shapes.length} shapes, ${snapshots.length} snapshots, ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
