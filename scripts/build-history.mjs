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
 * The words, eras and events are not made here: they are hand-written in client/src/history/rome.js, greece.js, britain.js, japan.js and china.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as topojson from 'topojson-client';
import polygonClipping from 'polygon-clipping';
import { geoArea, geoCentroid } from 'd3';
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
  /* Britain: every row that belonged to the Crown or the East India Company. The site colours land by the kind
     of rule it was under, not by row, so `part` sorts each separate piece of land into one of four kinds. */
  britain: {
    rows: Object.fromEntries(['Kingdom of England', 'Commonwealth of England', 'English Colonial Empire', 'Kingdom of Great Britain',
      'United Kingdom', 'British Empire', 'British Colonial Empire', 'British Africa', 'British Cape Colony', 'British Ceylon',
      'British East India Company', 'British Gold Coast', 'British Raj', 'British Overseas Territories', 'East Africa Protectorate',
      'Freetown Colony', 'North West Company', 'Bahrain', 'Emirate of Kuwait', 'Qatar', 'Trucial States', 'Commonwealth of Australia'].map((n) => [n, { label: n }])),
    from: 1583, to: 2024,
    /* Cliopatria takes Australia out in 1905 but Canada and South Africa in 1932 (the Statute of Westminster was
       passed in December 1931). All three follow the 1931 rule here. */
    skip: (p) => p.Name === 'Commonwealth of Australia' && p.FromYear > 1931,
    lastYear: (p) => (p.Name === 'Commonwealth of Australia' ? Math.min(p.ToYear, 1931) : p.ToYear),
    detail: (row) => (row.Area > 1e6 ? 0.09 : 0.03),
    /* the Union of South Africa (1910) is joined on to the rest of British Africa in the data, so it is cut out */
    carve: (p) => (p.Name === 'British Africa' && p.ToYear >= 1911 && p.ToYear <= 1931 ? { country: '710', name: 'Settler colonies and Dominions' } : null),
    part: (p, [lon, lat]) => {
      if (/^Kingdom|^United|^Commonwealth of England/.test(p.Name)) return { name: 'Britain and Ireland' };
      /* not British land: Hanover only shared a king (to 1837), and the zone in Germany was an occupation (1945-) */
      if (p.Name === 'British Empire' && lon > 5 && lon < 16 && lat > 46) return null;
      if (/Raj|East India/.test(p.Name)) return { name: lat < 10 && lon > 79 && lon < 82.5 ? 'Colonies and protectorates' : 'British India' };   // Ceylon was run separately
      if (lat > 24 && lon < -50) return { name: 'Settler colonies and Dominions' };
      if ((lat < -10 && lon > 112 && lon < 155) || (lat < -33 && lon > 165)) return { name: 'Settler colonies and Dominions' };
      /* Hong Kong was handed over on 1 July 1997; the data keeps it to 1999 */
      if (p.ToYear > 1997 && p.FromYear < 1998 && lat > 21 && lat < 24 && lon > 113 && lon < 115) return { name: 'Colonies and protectorates', to: 1997 };
      return { name: 'Colonies and protectorates' };
    },
  },
  /* Japan: the home islands hardly change and the map is zoomed right in, so they are drawn with Terra's own sharp
     coastline (`extra`) and Cliopatria only sets the years and the northern frontier. Cliopatria's own shapes are used
     for the empire outside Japan (`part`): the Kurils, Sakhalin, the Pacific islands and the wartime conquests. */
  japan: {
    rows: Object.fromEntries(['Warring States Japan', 'Tokugawa Shogunate', 'Empire of Japan'].map((n) => [n, { label: n }])),
    from: 540, to: 2024,
    detail: (row) => (row.Area > 1e6 ? 0.06 : 0.02),
    part: (p, [lon, lat]) => {
      const edge = { name: 'Lands on the edge' }, colony = { name: 'Colonies' }, war = { name: 'Occupied in war' };
      if (p.Name === 'Warring States Japan') return p.FromYear === 1595 && lon < 129 && lat > 35 ? { ...war, from: 1592, to: 1598 } : null;   // Hideyoshi in Korea
      if (lat > 43.3 && lat < 51.2 && lon > 145 && lon < 157) return edge;                                        // the Kurils
      if (lat > 45.8 && lat < 54 && lon > 141 && lon < 145) {                                                     // Sakhalin
        if (p.FromYear < 1905) return null;   // shared with Russia, then given up in 1875
        /* the data joins the occupied north to the southern half in 1920-25; only the south was a colony */
        if (p.FromYear >= 1920 && p.ToYear <= 1925) return null;
        return p.FromYear === 1917 ? { ...colony, to: 1925 } : colony;
      }
      if (lon < 143 && lon > 119.3 && lat > 21.5 && lat < 45.6 && !(lon < 123.5 && lat > 25.5) && !(lon < 131 && lat > 42.8)) return null;   // Japan, Taiwan and Korea: `extra`
      if (lon > 121 && lon < 123.5 && lat > 38.4 && lat < 40) return p.FromYear < 1905 ? null : colony;           // Liaodong was handed back within months in 1895
      if (lat > 0 && lat < 21 && lon > 131 && p.FromYear < 1942) return colony;                                   // the Pacific islands, a mandate from 1919
      if (lat > 0 && lat < 21 && lon > 131 && lon < 172) return colony;
      if (p.FromYear < 1932) return null;                                                                         // small concessions, and Fujian in 1920-23 (a mistake)
      if (lon > 104 && lon < 108.6 && lat > 8 && lat < 23.5) return null;                                         // Indochina: `extra`
      /* Burma, Indonesia and New Guinea fell in the first half of 1942; the data has them from 1943 */
      if (p.FromYear === 1942) return null;
      return p.FromYear === 1943 ? { ...war, from: 1942 } : war;
    },
    /* from 1932 Korea is joined on to Manchuria in the data, so it is cut out there and drawn on its own */
    carve: (p) => (p.Name === 'Empire of Japan' && p.FromYear >= 1932 ? [{ country: '410' }, { country: '408' }] : null),
    extra: (countryPolys) => {
      const jp = countryPolys('392'), at = (poly) => geoCentroid({ type: 'Polygon', coordinates: faceOut(poly) });
      const box = (w, s, e, n) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
      const cut = (polys, b) => polygonClipping.intersection(polys, b);
      const okinawa = jp.filter((p) => { const [lon, lat] = at(p); return lat < 29 && lon < 131; });
      const north = jp.filter((p) => at(p)[1] > 42.1);
      const main = jp.filter((p) => !okinawa.includes(p) && !north.includes(p));
      const matsumae = cut(north, box(139, 41, 140.6, 41.95));
      const ezo = polygonClipping.difference(north, box(139, 41, 140.6, 41.95));
      const J = 'Japan', L = 'Lands on the edge';
      return [
        /* the court's rule crept north: about 37.95 degrees at first, 38.75 from 814, all of Honshu once Yoritomo beat the Northern Fujiwara in 1189 */
        [J, 540, 813, cut(main, box(128, 28, 143, 37.95))],
        [J, 814, 1189, cut(main, box(128, 28, 143, 38.75))],
        [J, 1190, 1458, main],
        [J, 1459, 1868, [...main, ...matsumae]],
        [J, 1869, 1945, main],
        [J, 1946, 1953, [...main, ...north]],
        [J, 1954, 1971, [...main, ...north, ...okinawa.filter((p) => at(p)[1] > 27.7)]],
        [J, 1972, 2024, jp],
        [L, 1609, 1945, okinawa],
        [L, 1799, 1821, cut(ezo, box(142.6, 41, 146, 46))],
        [L, 1856, 1868, ezo],
        [L, 1869, 1945, north],
        ['Colonies', 1895, 1945, countryPolys('158')],
        ['Colonies', 1910, 1945, [...countryPolys('410'), ...countryPolys('408')]],
        /* Japanese troops moved in in 1940-41 but the French still governed until March 1945: drawn, not counted as Japan's */
        ['Japanese troops, French rule', 1941, 1944, ['704', '418', '116'].flatMap(countryPolys), true],
        ['Occupied in war', 1945, 1945, ['704', '418', '116'].flatMap(countryPolys)],
      ].map(([name, from, to, polys, hosted]) => ({ name, from, to, polys, hosted }));
    },
  },
  /* China: gold is whoever ruled all of it, teal is the land beyond the old heartland (here: outside the Ming borders
     of 1468), and in the divided times every state has its own name (its colour is in china.js). */
  china: china(),
};

function china() {
  const G = 'All of China', EDGE = 'Lands on the edge', KHAN = 'Rest of the Mongol Empire', SMALL = 'Small states';
  /* dynasties that held the whole heartland, and in which years */
  const whole = {
    'Shang Dynasty': [-1600, -1046], 'Zhou Dynasty': [-1045, -771], 'Qin Dynasty': [-221, -207], 'Han Dynasty': [-202, 206], 'Xin Dynasty': [6, 29],
    'Western Jin': [280, 303], 'Sui Dynasty': [589, 617], 'Tang Dynasty': [618, 906], 'Mongol Empire': [1279, 1293], 'Yuan Dynasty': [1294, 1367],
    'Ming Dynasty': [1368, 1644], 'Qing Dynasty': [1645, 1911], 'Republic of China': [1912, 1949], 'Empire of China': [1916, 1916], Kuomintang: [1928, 1929],
    "People's Republic of China": [1950, 2024],
  };
  /* states of the divided times: years, and the name on the map if it is not the same */
  const state = {
    Qin: [-770, -222], Chu: [-770, -224], Qi: [-770, -222], Yan: [-770, -223], Zhao: [-404, -226], Wei: [-404, -226], Han: [-404, -231], Jin: [-770, -405],
    Wu: [-770, -474], Yue: [-500, -334], 'Eastern Zhou': [-770, -257, 'Zhou'], Song: [-770, -285], 'Western Chu': [-206, -203, 'Chu'], 'Hán': [-206, -203, 'Han'],
    'Trưng sisters': [40, 43], 'Cao Wei': [220, 264, 'Wei'], 'Shu Han': [221, 262, 'Shu'], 'Eastern Wu': [207, 279, 'Wu'],
    'Former Zhao': [306, 336], 'Cheng Han': [306, 346], 'Former Liang': [324, 377], 'Later Zhao': [319, 352], 'Former Yan': [337, 370], 'Former Qin': [353, 393],
    'Later Yan': [387, 409], 'Later Qin': [387, 416], 'Western Qin': [387, 438], 'Western Yan': [387, 393], 'Later Liang': [387, 403], 'Northern Liang': [397, 440],
    'Southern Liang': [397, 413], 'Southern Yan': [402, 409], 'Northern Yan': [410, 438], Xia: [407, 431],
    'Northern Wei': [386, 533], 'Eastern Wei': [534, 549], 'Western Wei': [534, 556], 'Northern Qi': [550, 576], 'Northern Zhou': [557, 588], 'Sui Dynasty': [587, 588, 'Sui'],
    'Liu Song Dynasty': [420, 478, 'Liu Song'], 'Southern Qi': [479, 501], 'Liang Dynasty': [502, 556, 'Liang'], 'Chen Dynasty': [557, 588, 'Chen'],
    'Later Liang Dynasty': [907, 922, 'Later Liang'], 'Former Jin': [907, 922, 'Jin'], 'Later Tang': [923, 935], 'Later Jin': [907, 946], 'Later Han': [947, 959], 'Later Zhou': [951, 960],
    'Former Shu': [907, 925], 'Later Shu': [934, 979], 'Southern Han': [907, 979], 'Southern Wu': [907, 959], 'Southern Tang': [937, 979], Wuyue: [907, 979],
    Min: [907, 946], 'Southern Chu': [907, 959], Jingnan: [907, 969], 'Northern Han': [951, 979],
    'Liao Dynasty': [907, 1125, 'Liao'], 'Western Xia': [990, 1226], 'Great Jin': [1115, 1235, 'Jin'], 'Northern Song': [960, 1126, 'Song'], 'Southern Song': [1127, 1278, 'Song'], 'Mongol Empire': [1206, 1278, 'Mongols'],
    'Later Jin Dynasty': [1616, 1644, 'Manchus'], 'Shun Dynasty': [1632, 1644, 'Rebels'], 'Southern Ming': [1645, 1682],
    'Taiping Heavenly Kingdom': [1853, 1864, 'Taiping'], 'Panthay Rebellion': [1856, 1872, 'Yunnan rebels'],
    Kuomintang: [1917, 1927, 'Rival warlords'], 'Chinese Communists': [1928, 1931, 'Communists'], 'Communist Party of China': [1932, 1949, 'Communists'], 'Empire of Japan': [1931, 1945, 'Held by Japan'],
  };
  /* land that changed hands some years before the data says so: [last year of the old owner, new owner] */
  const taken = {
    'Later Han': [950, 'Later Zhou'], 'Later Zhou': [959, 'Song'], 'Southern Wu': [936, 'Southern Tang'], 'Later Shu': [965, 'Song'], 'Southern Han': [971, 'Song'],
    'Southern Tang': [975, 'Song'], Jingnan: [963, 'Song'], Wuyue: [978, 'Song'], 'Northern Zhou': [580, 'Sui'], 'Liang Dynasty': [556, 'Chen'],
  };
  /* rows that start later than the dynasty did: { name: [first year in the data, real year] } */
  const early = {
    'Zhou Dynasty': [-1000, -1045], 'Qin Dynasty': [-218, -221], 'Trưng sisters': [43, 40], 'Tang Dynasty': [623, 618], 'Ming Dynasty': [1375, 1368], 'Southern Song': [1139, 1127],
    'Shu Han': [224, 221], 'Later Zhao': [337, 319], 'Northern Wei': [387, 386], 'Northern Qi': [555, 550], 'Northern Zhou': [561, 557], 'Liu Song Dynasty': [426, 420],
    'Southern Qi': [480, 479], 'Liang Dynasty': [510, 502], 'Chen Dynasty': [561, 557], Xia: [410, 407], 'Later Tang': [926, 923], 'Later Shu': [936, 934],
    ...Object.fromEntries(['Later Liang Dynasty', 'Later Jin', 'Former Shu', 'Southern Han', 'Southern Wu', 'Wuyue', 'Min', 'Southern Chu', 'Liao Dynasty'].map((n) => [n, [911, 907]])),
    "People's Republic of China": [1953, 1951],   // Tibet: 1951
  };
  const small = ['Teng', 'Chen', 'Wey', 'Cao', 'Lu', 'Zheng', 'Cai', 'Zhu', 'Xu', 'Zhongshan'];
  /* 206-203 BC: what was left of the "Eighteen Kingdoms" between Liu Bang and Xiang Yu */
  const eighteen = ['Qi Kingdom', 'Dai', 'Jiujiang', 'Jiaodong Kingdom', 'Linjiang', 'Sai', 'Liaodong', 'Kingdom of Henan', 'Yong', 'Yin', 'Changshan', 'Yan', 'Wei'];
  let core = null, trung = null;
  return {
    rows: Object.fromEntries([...Object.keys(whole), ...Object.keys(state), ...small, ...eighteen].map((n) => [n, { label: n }])),
    from: -1600, to: 2024,
    detail: (row) => (row.Area > 5e6 ? 0.12 : row.Area > 1e6 ? 0.06 : 0.03),
    prepare: (all) => {
      const at = (name, year) => polygonsOf(simplifyShape(all.find((f) => f.properties.Name === name && f.properties.FromYear <= year && f.properties.ToYear >= year).geometry, 0.06, 0.004));
      core = at('Ming Dynasty', 1468); trung = at('Trưng sisters', 43);
    },
    split: (p, polys, countryPolys) => {
      const n = p.Name, out = [];
      const add = (name, from, to, list, min = 2e-6) => {
        const l = list.filter((q) => geoArea({ type: 'Polygon', coordinates: faceOut(q) }) > min);
        if (from <= to && l.length) out.push({ name, from, to, polys: l.map(faceOut) });
      };
      const first = early[n]?.[0] === p.FromYear ? early[n][1] : p.FromYear === -750 ? -770 : p.FromYear;
      /* the People's Republic row before Tibet ends when the next one now starts */
      const last = n === "People's Republic of China" && p.ToYear === 1952 ? 1950 : n === 'Later Liang Dynasty' ? Math.min(p.ToYear, 922) : p.ToYear;
      const clip = ([a, b]) => [Math.max(first, a), Math.min(last, b)];
      /* gold inside the heartland, another colour outside it (slivers under 5,000 km2 come from the two coastlines) */
      const goldAndEdge = (a, b, list, edge = EDGE) => {
        if (a > b) return;
        add(G, a, b, polygonClipping.intersection(list, core));
        add(edge, a, b, polygonClipping.difference(list, core), 1.2e-4);
      };
      const centre = (poly) => geoCentroid({ type: 'Polygon', coordinates: faceOut(poly) });

      if (small.includes(n) && last < -200) { add(SMALL, first, last, polys); return out; }
      if (eighteen.includes(n) && first >= -208 && last <= -200) { add(SMALL, ...clip([-206, -203]), polys); return out; }
      if (n === 'Qi Kingdom') return out;
      /* Taiwan, governed separately since 1949 (the row of 1950-52 also holds Hainan, which was lost in 1950) */
      if (n === 'Republic of China' && first >= 1950) { add('Taiwan', first, last, polys.filter((q) => centre(q)[0] > 118)); return out; }
      /* what the data still calls "Han" in 224-237 is the middle Yangtze and the far south, which Wu held */
      if (n === 'Han Dynasty' && first === 224) { add('Wu', first, last, polys); return out; }
      if (n === 'Han Dynasty' && last > 206) { add('Wei', Math.max(207, first), last, polys); return out; }
      if (n === 'Han Dynasty' && last >= 40 && first <= 43) {   // the Trung sisters' three years are cut out
        goldAndEdge(first, Math.min(last, 39), polys);
        goldAndEdge(Math.max(first, 40), Math.min(last, 43), polygonClipping.difference(polys, trung));
        goldAndEdge(Math.max(first, 44), last, polys);
        return out;
      }
      if (n === 'Western Jin') {   // the name stays the same in the data after the north was lost
        add('Jin', first, Math.min(last, 279), polys);
        goldAndEdge(...clip([280, 303]), polys);
        add('Jin', Math.max(304, first), Math.min(419, last), polys);
        return out;
      }
      if (n === 'Later Jin' && last < 930) { add('Jin', first, Math.min(last, 922), polys); return out; }   // the Jin of Shanxi, before it became the Later Tang
      if (n === 'Southern Ming') {
        for (const q of polys) {
          const taiwan = centre(q)[0] > 119.8 && centre(q)[1] < 25.5;
          add(taiwan ? 'Taiwan (Zheng family)' : first >= 1673 ? 'Rebel lords' : 'Southern Ming', first, last, [q]);
        }
        return out;
      }
      if (n === 'Communist Party of China') {
        /* in 1938-39 the data counts Xinjiang, which had a warlord close to Moscow, with the Communists, and then leaves it blank to 1942 */
        const west = polys.filter((q) => centre(q)[0] < 97);
        if (west.length && first === 1938) add('Xinjiang (own warlord)', 1938, 1942, west);
        add('Communists', first, last, polys.filter((q) => !west.includes(q)));
        return out;
      }
      if (n === 'Empire of Japan') { add('Held by Japan', ...clip(state[n]), polygonClipping.intersection(polys, countryPolys('156'))); return out; }

      if (whole[n]) {
        const [a, b] = clip(whole[n]);
        if (n === "People's Republic of China") add(G, a, b, polys);
        else goldAndEdge(a, b, polys, n === 'Mongol Empire' ? KHAN : EDGE);
      }
      if (state[n]) {
        const [a, b] = clip(state[n]), name = state[n][2] || n, t = taken[n];
        if (t) { add(name, a, Math.min(b, t[0]), polys); add(t[1], Math.max(a, t[0] + 1), b, polys); } else add(name, a, b, polys);
      }
      return out;
    },
  };
}

/* Split one row into its kinds of land (E.part). Returns [{ name, from, to, polys }]. */
function splitRow(E, p, polys, countryPolys) {
  const groups = new Map();
  const add = (name, to, poly, from = p.FromYear) => { const k = `${name}|${from}|${to}`; if (!groups.has(k)) groups.set(k, { name, from, to, polys: [] }); groups.get(k).polys.push(poly); };
  const last = E.lastYear ? E.lastYear(p) : p.ToYear;
  let rest = polys;
  for (const cut of [E.carve?.(p) || []].flat()) {   // a cut with no name is only cut away
    const c = countryPolys(cut.country);
    if (cut.name) for (const poly of polygonClipping.intersection(rest, c)) add(cut.name, last, poly);
    rest = polygonClipping.difference(rest, c);
  }
  for (const poly of rest) {
    const part = E.part(p, geoCentroid({ type: 'Polygon', coordinates: faceOut(poly) }));
    if (part) add(part.name, part.to ?? last, poly, part.from);
  }
  return [...groups.values()].map((g) => ({ ...g, polys: g.polys.map(faceOut) }));
}
/* d3 draws on a sphere, where a ring's direction says which side is inside: a ring that seems to cover
   more than half the Earth is turned round, or the empire would be drawn as everything except itself */
const faceOut = (poly) => (geoArea({ type: 'Polygon', coordinates: poly }) > 2 * Math.PI ? poly.map((ring) => ring.slice().reverse()) : poly);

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
      return { id: f.id || f.properties.name, name: f.properties.name, lonlat: polygonsOf(f.geometry), polys, box: bboxOf(polys), area: areaOf(polys) };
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
    E.prepare?.(all);
    const rows = all.filter((f) => f.properties.Type === 'POLITY' && E.rows[f.properties.Name] && f.properties.ToYear >= E.from && f.properties.FromYear <= E.to && !E.skip?.(f.properties))
      .sort((a, b) => a.properties.FromYear - b.properties.FromYear);
    console.log(`${id}: ${rows.length} rows`);

    /* one shape per row, each with its cover of today's countries */
    const shapes = [], covers = new Map();
    for (const [i, row] of rows.entries()) {
      const p = row.properties;
      const geometry = simplifyShape(row.geometry, E.detail(p), 0.004);
      if (!geometry) continue;
      geometry.coordinates = geometry.coordinates.map(faceOut);
      if (E.part || E.split) {
        const whole = geoArea(geometry);
        for (const g of (E.split || ((q, r, c) => splitRow(E, q, r, c)))(p, geometry.coordinates, (id) => countries.find((c) => c.id === id).lonlat)) {
          const part = { type: 'MultiPolygon', coordinates: g.polys };
          const area = Math.round((p.Area * geoArea(part)) / whole / 1000) * 1000;
          /* most pieces stay the same from one row to the next: one longer entry instead of a copy */
          const key = JSON.stringify(part.coordinates);
          const same = shapes.find((s) => s.name === g.name && s.key === key && s.to + 1 === g.from);
          if (same) { same.to = g.to; continue; }
          if (!covers.has(key)) covers.set(key, coverShares(part, countries, 0.0005));
          shapes.push({ name: g.name, side: null, from: g.from, to: g.to, area, wiki: null, cover: covers.get(key), geometry: part, key });
        }
        if (i % 20 === 0) console.log(`  ${i}/${rows.length}`);
        continue;
      }
      const cover = coverShares(geometry, countries, 0.0005);
      shapes.push({ name: E.relabel?.(p) || E.rows[p.Name].label, side: E.rows[p.Name].side || null, from: p.FromYear, to: p.ToYear, area: Math.round(p.Area / 1000) * 1000, wiki: p.Wikipedia || null, cover, geometry });
      if (i % 20 === 0) console.log(`  ${i}/${rows.length}`);
    }

    /* shapes that are not in Cliopatria, or are drawn too roughly there, made from today's countries */
    for (const x of E.extra ? E.extra((id) => countries.find((c) => c.id === id).lonlat) : []) {
      const geometry = simplifyShape({ type: 'MultiPolygon', coordinates: x.polys }, 0.008, 0.001);
      geometry.coordinates = geometry.coordinates.map(faceOut);
      const area = x.hosted ? 0 : Math.round((geoArea(geometry) * 6371 ** 2) / 1000) * 1000;
      shapes.push({ name: x.name, side: null, from: x.from, to: x.to, area, wiki: null, cover: x.hosted ? {} : coverShares(geometry, countries, 0.0005), geometry });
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
      shapes: shapes.map(({ cover, key, ...s }) => s),
      snapshots,
    };
    const dest = path.join(outDir, `${id}-borders.json`);
    fs.writeFileSync(dest, JSON.stringify(out));
    console.log(`wrote ${path.relative(root, dest)}: ${shapes.length} shapes, ${snapshots.length} snapshots, ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
