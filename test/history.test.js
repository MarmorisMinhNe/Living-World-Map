import { describe, expect, it } from 'vitest';
import { coverRanges, eraAt, fmtPeople, fmtShare, fmtYear, makeScale, peopleRange, rough, rulersAt, snapshotAt } from '../client/src/history/model.js';
import { ROME } from '../client/src/history/rome.js';
import { GREECE } from '../client/src/history/greece.js';
import { BRITAIN } from '../client/src/history/britain.js';
import { JAPAN } from '../client/src/history/japan.js';
import { CHINA } from '../client/src/history/china.js';
import { SENGOKU } from '../client/src/history/sengoku.js';
import fs from 'node:fs';
import { areaOf, coverShares, simplifyRing, toEqualArea } from '../scripts/history-geo.mjs';

describe('History mode sums', () => {
  const borders = { snapshots: [{ from: -500, to: -301 }, { from: -300, to: 0 }, { from: 10, to: 20 }] };
  it('finds the border in force in a year, and nothing in a gap', () => {
    expect(snapshotAt(borders, -400)).toBe(borders.snapshots[0]);
    expect(snapshotAt(borders, -300)).toBe(borders.snapshots[1]);
    expect(snapshotAt(borders, 0)).toBe(borders.snapshots[1]);
    expect(snapshotAt(borders, 5)).toBeNull();
    expect(snapshotAt(borders, 21)).toBeNull();
    expect(snapshotAt(null, 1)).toBeNull();
  });
  it('writes years the way people say them', () => {
    expect(fmtYear(-753)).toBe('753 BC');
    expect(fmtYear(117)).toBe('117 AD');
  });
  it('maps years to the slider and back, with the epilogue squeezed', () => {
    const s = makeScale([{ from: -753, to: 476, share: 0.85 }, { from: 476, to: 1453, share: 0.15 }]);
    expect(s.toX(-753)).toBe(0);
    expect(s.toX(476)).toBeCloseTo(850);
    expect(s.toX(1453)).toBeCloseTo(1000);
    for (const y of [-753, -216, 117, 476, 1000, 1453]) expect(Math.abs(s.toYear(s.toX(y)) - y)).toBeLessThanOrEqual(1);
  });
  it('turns shares into ranges, narrow for slivers and wide for big shares', () => {
    const r = coverRanges({ ITA: 1, DEU: 0.2, POL: 0.003 }, 0.1);
    expect(r.map((x) => x.id)).toEqual(['ITA', 'DEU', 'POL']);
    expect(r[0]).toMatchObject({ low: 0.9, high: 1 });
    expect(r[1].low).toBeCloseTo(0.16); expect(r[1].high).toBeCloseTo(0.24);
    expect(r[2].high).toBeLessThan(0.01);
    expect(coverRanges({ GBR: 0.5 }, 0.1, { GBR: [0.2, 0.3] })[0]).toMatchObject({ low: 0.2, high: 0.3 });
    expect(fmtShare(0.9, 1)).toBe('90–100%');
    expect(fmtShare(0, 0.012)).toBe('up to 1%');
  });
  it('adds up today\'s people as a range, skipping countries with no figure', () => {
    const p = peopleRange([{ id: 'A', low: 0.5, high: 1 }, { id: 'B', low: 0, high: 0.1 }, { id: 'C', low: 1, high: 1 }], (id) => ({ A: 100, B: 1000 })[id]);
    expect(p).toEqual({ low: 50, high: 200, known: 2 });
    expect(rough(437812000)).toBe(440000000);
    expect(fmtPeople(437812000)).toBe('438 million');
  });
});

describe('Rome data', () => {
  const ids = new Set();
  it('has unique event ids, real places and years inside their era', () => {
    for (const ev of ROME.events) {
      expect(ids.has(ev.id), ev.id).toBe(false); ids.add(ev.id);
      const era = ROME.eras.find((e) => e.id === ev.era);
      expect(era, ev.id).toBeTruthy();
      expect(eraAt(ROME.eras, ev.year).id, `${ev.id} (${ev.year}) should fall in ${ev.era}`).toBe(ev.era);
      expect(Math.abs(ev.ll[0])).toBeLessThanOrEqual(90);
      expect(Math.abs(ev.ll[1])).toBeLessThanOrEqual(180);
      expect(ev.fact, ev.id).toBeTruthy();
      expect(typeof ev.note).toBe('string');
    }
  });
  it('has eras in order that join up, each showing a year inside itself', () => {
    ROME.eras.forEach((e, i) => {
      if (i) expect(e.from).toBe(ROME.eras[i - 1].to + 1);
      expect(eraAt(ROME.eras, e.year)).toBe(e);
    });
  });
  it('knows who ruled', () => {
    expect(rulersAt(ROME.rulers, 117).map((r) => r.name)).toEqual(['Trajan', 'Hadrian']);
    expect(rulersAt(ROME.rulers, -44).map((r) => r.name)).toEqual(['Julius Caesar (dictator)']);
  });
  it('has the story written for every era and event', () => {
    for (const e of ROME.eras) { expect(e.note.length, e.id).toBeGreaterThan(80); expect(e.legacy.length, e.id).toBeGreaterThan(80); }
    for (const ev of ROME.events) expect(ev.note.length, ev.id).toBeGreaterThan(80);
  });
});

describe('Greece data', () => {
  const okLL = (ll) => Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180;
  it('has unique ids across events, cities and myths', () => {
    const ids = [...GREECE.events, ...GREECE.cities, ...GREECE.myths].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('puts every event inside its era, with a place, a fact and a story', () => {
    for (const ev of GREECE.events) {
      expect(eraAt(GREECE.eras, ev.year).id, `${ev.id} (${ev.year}) should fall in ${ev.era}`).toBe(ev.era);
      expect(okLL(ev.ll), ev.id).toBe(true);
      expect(ev.fact, ev.id).toBeTruthy();
      expect(ev.note.length, ev.id).toBeGreaterThan(80);
      for (const r of ev.routes || []) { expect(r.length, ev.id).toBeGreaterThanOrEqual(2); expect(r.every(okLL), ev.id).toBe(true); }
    }
  });
  it('has eras that join up and a slider that covers them all', () => {
    GREECE.eras.forEach((e, i) => {
      if (i) expect(e.from).toBe(GREECE.eras[i - 1].to + 1);
      expect(eraAt(GREECE.eras, e.year)).toBe(e);
      expect(e.note.length, e.id).toBeGreaterThan(80); expect(e.legacy.length, e.id).toBeGreaterThan(80);
    });
    const s = makeScale(GREECE.scale);
    expect(GREECE.scale.reduce((t, g) => t + g.share, 0)).toBeCloseTo(1);
    GREECE.scale.forEach((g, i) => { if (i) expect(g.from).toBe(GREECE.scale[i - 1].to); });
    for (const y of [-1600, -480, -330, -30, 1830]) expect(Math.abs(s.toYear(s.toX(y)) - y)).toBeLessThanOrEqual(1);
  });
  it('gives myths no year but two times and at least one stamp', () => {
    for (const m of GREECE.myths) {
      expect(m.year, m.id).toBeUndefined();
      expect(m.setIn && m.firstTold, m.id).toBeTruthy();
      expect(m.stamps.length, m.id).toBeGreaterThan(0);
      expect(okLL(m.ll), m.id).toBe(true);
    }
  });
  it('shows each city only while it matters, and knows who led', () => {
    for (const c of GREECE.cities) { expect(c.from, c.id).toBeLessThan(c.to); expect(c.iso3, c.id).toMatch(/^[A-Z]{3}$/); expect(c.sym, c.id).toBeTruthy(); }
    expect(rulersAt(GREECE.rulers, -480).map((r) => r.name)).toEqual(['Athens (democracy)', 'Sparta (two kings)']);
    expect(rulersAt(GREECE.rulers, -330).map((r) => r.name)).toEqual(['Alexander the Great']);
  });
});

describe('Britain data', () => {
  const okLL = (ll) => Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180;
  const borders = JSON.parse(fs.readFileSync(new URL('../client/public/history/britain-borders.json', import.meta.url), 'utf8'));
  const kindsIn = (year) => new Set(snapshotAt(borders, year).shapes.map((i) => borders.shapes[i].name));
  it('puts every event inside its era, with a place, a fact and a story', () => {
    expect(new Set(BRITAIN.events.map((e) => e.id)).size).toBe(BRITAIN.events.length);
    for (const ev of BRITAIN.events) {
      expect(eraAt(BRITAIN.eras, ev.year).id, `${ev.id} (${ev.year}) should fall in ${ev.era}`).toBe(ev.era);
      expect(okLL(ev.ll), ev.id).toBe(true);
      expect(ev.fact && ev.where, ev.id).toBeTruthy();
      expect(ev.note.length, ev.id).toBeGreaterThan(80);
      for (const r of ev.routes || []) expect(r.length >= 2 && r.every(okLL), ev.id).toBe(true);
    }
  });
  it('has eras that join up and a slider that covers them all', () => {
    BRITAIN.eras.forEach((e, i) => {
      if (i) expect(e.from).toBe(BRITAIN.eras[i - 1].to + 1);
      expect(eraAt(BRITAIN.eras, e.year)).toBe(e);
      expect(e.note.length, e.id).toBeGreaterThan(80); expect(e.legacy.length, e.id).toBeGreaterThan(80);
      if (e.id !== 'epilogue') expect(e.gained && e.paid, e.id).toBeTruthy();
    });
    expect(BRITAIN.scale.reduce((t, g) => t + g.share, 0)).toBeCloseTo(1);
    BRITAIN.scale.forEach((g, i) => { if (i) expect(g.from).toBe(BRITAIN.scale[i - 1].to); });
  });
  it('knows who was on the throne every year', () => {
    for (let y = BRITAIN.from; y <= BRITAIN.to; y++) if (y !== 1659) expect(rulersAt(BRITAIN.rulers, y).length, String(y)).toBeGreaterThan(0);
  });
  it('gives every independence flag a year, a place, a story and a picture', () => {
    expect(new Set(BRITAIN.flags.map((f) => f.iso3)).size).toBe(BRITAIN.flags.length);
    for (const f of BRITAIN.flags) {
      expect(f.year >= 1776 && f.year <= 1997, f.iso3).toBe(true);
      expect(okLL(f.ll) && f.how.length > 30, f.iso3).toBe(true);
      expect(fs.existsSync(new URL(`../client/public/flags/${f.iso2}.svg`, import.meta.url)), f.iso2).toBe(true);
    }
  });
  it('has a border for every year, and explains every colour on the map', () => {
    for (let y = BRITAIN.from; y <= BRITAIN.to; y++) expect(snapshotAt(borders, y), String(y)).toBeTruthy();
    for (const s of borders.shapes) { expect(BRITAIN.shapeColors[s.name], s.name).toBeTruthy(); expect(BRITAIN.legend.some((l) => l.name === s.name), s.name).toBe(true); }
  });
  it('fixes the known mistakes in the border data', () => {
    const share = (year, id) => snapshotAt(borders, year).cover[id] || 0;
    expect(share(1920, '036')).toBeGreaterThan(0.9);          // Australia stays in until 1931, like Canada
    expect(share(1920, '124')).toBeGreaterThan(0.9);
    expect(share(1932, '036')).toBe(0); expect(share(1932, '124')).toBeLessThan(0.1);   // only Newfoundland left
    expect(share(1830, '276')).toBe(0); expect(share(1945, '276')).toBe(0);             // no Hanover, no occupation zone
    expect(share(1997, '344')).toBeGreaterThan(0.3); expect(share(1998, '344')).toBe(0); // Hong Kong
    expect(kindsIn(1880).has('British India')).toBe(true); expect(kindsIn(1960).has('British India')).toBe(false);
  });
});

describe('Japan data', () => {
  const okLL = (ll) => Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180;
  const borders = JSON.parse(fs.readFileSync(new URL('../client/public/history/japan-borders.json', import.meta.url), 'utf8'));
  const kindsIn = (year) => new Set(snapshotAt(borders, year).shapes.map((i) => borders.shapes[i].name));
  const share = (year, id) => snapshotAt(borders, year).cover[id] || 0;
  it('puts every event inside its era, with a place, a fact and a story', () => {
    expect(new Set(JAPAN.events.map((e) => e.id)).size).toBe(JAPAN.events.length);
    for (const ev of JAPAN.events) {
      expect(eraAt(JAPAN.eras, ev.year).id, `${ev.id} (${ev.year}) should fall in ${ev.era}`).toBe(ev.era);
      expect(okLL(ev.ll), ev.id).toBe(true);
      expect(ev.fact && ev.where, ev.id).toBeTruthy();
      expect(ev.note.length, ev.id).toBeGreaterThan(80);
      for (const r of ev.routes || []) expect(r.length >= 2 && r.every(okLL), ev.id).toBe(true);
    }
  });
  it('has eras that join up and a slider that covers them all', () => {
    JAPAN.eras.forEach((e, i) => {
      if (i) expect(e.from).toBe(JAPAN.eras[i - 1].to + 1);
      expect(eraAt(JAPAN.eras, e.year)).toBe(e);
      expect(e.note.length, e.id).toBeGreaterThan(80); expect(e.legacy.length, e.id).toBeGreaterThan(80);
      if (e.id !== 'epilogue') expect(e.gained && e.paid, e.id).toBeTruthy();
    });
    expect(JAPAN.scale.reduce((t, g) => t + g.share, 0)).toBeCloseTo(1);
    JAPAN.scale.forEach((g, i) => { if (i) expect(g.from).toBe(JAPAN.scale[i - 1].to); });
  });
  it('knows one ruler, one seat of power and a border for every year', () => {
    for (let y = JAPAN.from; y <= JAPAN.to; y++) {
      expect(rulersAt(JAPAN.rulers, y).length, String(y)).toBe(1);
      expect(rulersAt(JAPAN.capitals, y).length, String(y)).toBe(1);
      expect(snapshotAt(borders, y), String(y)).toBeTruthy();
    }
  });
  it('explains every colour on the map, and points the closed country at its card', () => {
    for (const s of borders.shapes) { expect(JAPAN.shapeColors[s.name], s.name).toBeTruthy(); expect(JAPAN.legend.some((l) => l.name === s.name), s.name).toBe(true); }
    expect(JAPAN.events.find((e) => e.id === JAPAN.doors.event).year).toBe(JAPAN.doors.from);
    expect(JAPAN.doors.list.every((d) => okLL(d.ll) && okLL(d.out))).toBe(true);
  });
  it('names a holder for every province in the Warring States, in order', () => {
    const topo = JSON.parse(fs.readFileSync(new URL('../client/public/history/japan-clans.json', import.meta.url), 'utf8'));
    const names = topo.objects.provinces.geometries.map((g) => g.properties.prov);
    expect([...names].sort()).toEqual(Object.keys(SENGOKU.land).sort());
    for (const [name, list] of Object.entries(SENGOKU.land)) {
      list.forEach(([from, id], i) => {
        expect(from >= SENGOKU.from && from <= SENGOKU.to, name).toBe(true);
        expect(id === '' || !!SENGOKU.clans[id], `${name}: ${id}`).toBe(true);
        if (i) expect(from, name).toBeGreaterThan(list[i - 1][0]);
      });
    }
    const era = JAPAN.eras.find((e) => e.id === SENGOKU.era);
    expect([era.from, era.to]).toEqual([SENGOKU.from, SENGOKU.to]);
    expect(SENGOKU.holder('Owari', 1560)).toBe('oda'); expect(SENGOKU.holder('Kai', 1575)).toBe('takeda');
    expect(SENGOKU.holder('Kai', 1582)).toBe('oda'); expect(new Set(names.map((n) => SENGOKU.holder(n, 1595)))).toEqual(new Set(['unified']));
  });
  it('fixes the known mistakes in the border data', () => {
    expect(share(1940, '410')).toBeGreaterThan(0.9); expect(share(1909, '410')).toBe(0);   // Korea is its own colony from 1910
    expect(kindsIn(1595).has('Occupied in war')).toBe(true); expect(kindsIn(1600).has('Occupied in war')).toBe(false);
    expect(share(1921, '156')).toBeLessThan(0.005);                                         // no Fujian
    expect(share(1942, '360')).toBeGreaterThan(0.8); expect(share(1942, '104')).toBeGreaterThan(0.5);   // Indonesia and Burma
    expect(kindsIn(1943).has('Japanese troops, French rule')).toBe(true); expect(share(1943, '704')).toBeLessThan(0.05);
    expect(share(1945, '704')).toBeGreaterThan(0.9);                                        // Vietnam after March 1945
    expect(share(1700, '392')).toBeLessThan(share(1880, '392')); expect(share(2000, '392')).toBeGreaterThan(0.95);
  });
});

describe('Border geometry for the build script', () => {
  it('simplifies a closed ring and keeps it closed', () => {
    const ring = [[0, 0], [1, 0.001], [2, 0], [2, 2], [0, 2], [0, 0]];
    const s = simplifyRing(ring, 0.01);
    expect(s[0]).toEqual(s[s.length - 1]);
    expect(s.length).toBeLessThan(ring.length);
  });
  it('measures how much of a country a shape covers', () => {
    const square = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
    const polys = toEqualArea([square(0, 0, 10, 10)]);
    const country = { id: 'X', polys, box: [0, 0, 10, 10], area: areaOf(polys) };
    const cover = coverShares({ type: 'Polygon', coordinates: square(0, 0, 5, 10) }, [country]);
    expect(cover.X).toBeGreaterThan(0.45); expect(cover.X).toBeLessThan(0.55);
    expect(coverShares({ type: 'Polygon', coordinates: square(20, 20, 30, 30) }, [country])).toEqual({});
  });
});

describe('China data', () => {
  const okLL = (ll) => Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180;
  const borders = JSON.parse(fs.readFileSync(new URL('../client/public/history/china-borders.json', import.meta.url), 'utf8'));
  const namesIn = (year) => new Set(snapshotAt(borders, year).shapes.map((i) => borders.shapes[i].name));
  it('puts every event inside its era, with a place, a fact and a story', () => {
    expect(new Set(CHINA.events.map((e) => e.id)).size).toBe(CHINA.events.length);
    expect(CHINA.events.length).toBe(26);
    for (const ev of CHINA.events) {
      expect(eraAt(CHINA.eras, ev.year).id, `${ev.id} (${ev.year}) should fall in ${ev.era}`).toBe(ev.era);
      expect(okLL(ev.ll), ev.id).toBe(true);
      expect(ev.fact && ev.where, ev.id).toBeTruthy();
      expect(ev.note.length, ev.id).toBeGreaterThan(80);
      for (const r of ev.routes || []) expect(r.length >= 2 && r.every(okLL), ev.id).toBe(true);
    }
  });
  it('has eras that join up and a slider that covers them all', () => {
    CHINA.eras.forEach((e, i) => {
      if (i) expect(e.from).toBe(CHINA.eras[i - 1].to + 1);
      expect(eraAt(CHINA.eras, e.year)).toBe(e);
      expect(e.note.length > 80 && e.legacy.length > 80 && e.gained && e.paid, e.id).toBeTruthy();
    });
    expect(CHINA.scale.reduce((t, g) => t + g.share, 0)).toBeCloseTo(1);
    CHINA.scale.forEach((g, i) => { if (i) expect(g.from).toBe(CHINA.scale[i - 1].to); });
    expect([CHINA.scale[0].from, CHINA.scale.at(-1).to]).toEqual([CHINA.from, CHINA.to]);
  });
  it('knows who was in charge, and has a border, every single year', () => {
    for (let y = CHINA.from; y <= CHINA.to; y++) {
      expect(rulersAt(CHINA.rulers, y).length, String(y)).toBeGreaterThan(0);
      expect(snapshotAt(borders, y), String(y)).toBeTruthy();
    }
  });
  it('has a colour for every name on the map', () => {
    for (const s of borders.shapes) expect(CHINA.shapeColors[s.name], s.name).toBeTruthy();
  });
  it('shows one China in gold with its dynasty, and many in the striped years', () => {
    CHINA.pulse.forEach(([a], i) => { if (i) expect(a).toBe(CHINA.pulse[i - 1][1] + 1); });
    expect([CHINA.pulse[0][0], CHINA.pulse.at(-1)[1]]).toEqual([CHINA.from, CHINA.to]);
    for (const [a, b, one] of CHINA.pulse) {
      for (const y of [a, Math.round((a + b) / 2), b]) {
        if (one) { expect(namesIn(y).has('All of China'), String(y)).toBe(true); expect(CHINA.dynasties.some(([f, t]) => y >= f && y <= t), String(y)).toBe(true); }
        else if (y < 1912) expect(namesIn(y).has('All of China'), String(y)).toBe(false);
      }
    }
  });
  it('puts the three kingdoms, the Trưng sisters and Taiwan where they belong', () => {
    expect(namesIn(235)).toEqual(new Set(['Wei', 'Shu', 'Wu']));
    expect(namesIn(41).has('Trưng sisters')).toBe(true);
    expect(namesIn(44).has('Trưng sisters')).toBe(false);
    expect(namesIn(1949).has('Taiwan')).toBe(false);
    expect(namesIn(1950).has('Taiwan')).toBe(true);
    expect(snapshotAt(borders, 1860).shapes.some((i) => borders.shapes[i].name === 'Taiping')).toBe(true);
  });
});
