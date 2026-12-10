import { describe, expect, it } from 'vitest';
import { coverRanges, eraAt, fmtPeople, fmtShare, fmtYear, makeScale, peopleRange, rough, rulersAt, snapshotAt } from '../client/src/history/model.js';
import { ROME } from '../client/src/history/rome.js';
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
