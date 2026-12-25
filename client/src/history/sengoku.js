/*
 * Japan's Warring States: who held which province, year by year (drawn by history.js when the switch is on).
 *
 * `land` lists, for each province, [first year, clan]. A province with no entry yet belongs to smaller lords ('').
 * It names the MAIN holder only: most provinces were shared, and borders moved almost every season.
 * Province shapes: client/public/history/japan-clans.json (scripts/build-clans.py), merged from today's municipalities.
 */
const TOKUGAWA = '#4f9d45', TOYOTOMI = '#8b5cd6';

/* `first`: its name is placed before the others, so it never gets lost in a crowd */
const clans = {
  oda: { name: 'Oda', lead: 'Nobunaga', color: '#f0b429', first: true },
  takeda: { name: 'Takeda', lead: 'Shingen, then Katsuyori', color: '#d5342b' },
  uesugi: { name: 'Uesugi', lead: 'Kenshin, then Kagekatsu', color: '#3a7bd0' },
  hojo: { name: 'Hojo', lead: 'five generations at Odawara', color: '#25a08f' },
  imagawa: { name: 'Imagawa', lead: 'Yoshimoto until 1560', color: '#c474b8' },
  tokugawa: { name: 'Tokugawa', lead: 'Ieyasu', color: TOKUGAWA },
  toyotomi: { name: 'Toyotomi', lead: 'Hideyoshi', color: TOYOTOMI },
  mori: { name: 'Mori', lead: 'Motonari, then Terumoto', color: '#e8752a' },
  shimazu: { name: 'Shimazu', lead: 'lords of the far south', color: '#d44a86' },
  otomo: { name: 'Otomo', lead: 'Sorin, who became a Christian', color: '#58b4dd' },
  chosokabe: { name: 'Chosokabe', lead: 'Motochika', color: '#a9bd36' },
  date: { name: 'Date', lead: 'Masamune from 1584', color: '#5563c9' },
  hosokawa: { name: 'Hosokawa', lead: 'the shogun\'s deputies', color: '#5f9e86' },
  miyoshi: { name: 'Miyoshi', lead: 'Nagayoshi', color: '#b5654c' },
  ouchi: { name: 'Ouchi', lead: 'rich from trade with China', color: '#8d9b3f' },
  amago: { name: 'Amago', lead: 'Tsunehisa, then Haruhisa', color: '#96703f' },
  yamana: { name: 'Yamana', lead: 'Sozen led the western side in 1467', color: '#7f8fd0' },
  ryuzoji: { name: 'Ryuzoji', lead: 'Takanobu', color: '#6fae5a' },
  asakura: { name: 'Asakura', lead: 'Yoshikage until 1573', color: '#46a3a8' },
  azai: { name: 'Azai', lead: 'Nagamasa until 1573', color: '#7d6bc4' },
  rokkaku: { name: 'Rokkaku', lead: 'lost to Nobunaga in 1568', color: '#c98d4b' },
  saito: { name: 'Saito', lead: 'Dosan, "the Viper"', color: '#4c8fb8' },
  ikko: { name: 'Ikko-ikki', lead: 'farmers and monks who ruled themselves', color: '#e0906a' },
  satake: { name: 'Satake', lead: 'Yoshishige', color: '#c77f93' },
  ashina: { name: 'Ashina', lead: 'lost to Date in 1589', color: '#ab8fd8' },
  mogami: { name: 'Mogami', lead: 'Yoshiaki', color: '#7bb27a' },
  nanbu: { name: 'Nanbu', lead: 'lords of the far north', color: '#8d97b5' },
  /* after 1590 the clans still exist, but under one ruler */
  unified: { name: 'Hideyoshi rules', lead: 'the clans keep land, but obey him', color: TOYOTOMI },
  east: { name: 'Eastern side', lead: 'with Tokugawa Ieyasu', color: TOKUGAWA },
  west: { name: 'Western side', lead: 'with Ishida Mitsunari', color: TOYOTOMI },
  peace: { name: 'Ieyasu rules', lead: 'the clans keep land, but obey him', color: TOKUGAWA },
};

const land = {
  /* the far north */
  Nanbu: [[1467, 'nanbu']], Mogami: [[1467, 'mogami']], Date: [[1467, 'date']], Aizu: [[1467, 'ashina'], [1589, 'date']],
  Sendo: [[1589, 'date']], Shonai: [[1588, 'uesugi']], Akita: [], Kasai: [], Iwaki: [],
  /* around Tokyo */
  Izu: [[1493, 'hojo']], Sagami: [[1516, 'hojo']], Musashi: [[1546, 'hojo']], Shimosa: [[1566, 'hojo']], Kazusa: [[1577, 'hojo']],
  Kozuke: [[1467, 'uesugi'], [1552, 'hojo'], [1560, 'uesugi'], [1566, 'takeda'], [1582, 'oda'], [1583, 'hojo']],
  Hitachi: [[1562, 'satake']], Shimotsuke: [], 'Awa (Chiba)': [],
  /* the centre */
  Kai: [[1467, 'takeda'], [1582, 'oda'], [1583, 'tokugawa']], Shinano: [[1553, 'takeda'], [1582, 'oda'], [1583, 'tokugawa']],
  Suruga: [[1467, 'imagawa'], [1569, 'takeda'], [1582, 'tokugawa']], Totomi: [[1517, 'imagawa'], [1569, 'tokugawa']],
  Mikawa: [[1549, 'imagawa'], [1565, 'tokugawa']], Owari: [[1559, 'oda']], Mino: [[1542, 'saito'], [1567, 'oda'], [1583, 'toyotomi']],
  Hida: [[1585, 'toyotomi']], Echigo: [[1467, 'uesugi']], Sado: [[1589, 'uesugi']],
  Etchu: [[1576, 'uesugi'], [1582, 'oda'], [1585, 'toyotomi']], Noto: [[1577, 'uesugi'], [1581, 'oda'], [1583, 'toyotomi']],
  Kaga: [[1488, 'ikko'], [1580, 'oda'], [1583, 'toyotomi']], Echizen: [[1471, 'asakura'], [1573, 'oda'], [1583, 'toyotomi']],
  Wakasa: [[1573, 'oda'], [1583, 'toyotomi']],
  /* around Kyoto */
  'North Omi': [[1534, 'azai'], [1573, 'oda'], [1583, 'toyotomi']], Omi: [[1467, 'rokkaku'], [1568, 'oda'], [1583, 'toyotomi']],
  Iga: [[1581, 'oda'], [1584, 'toyotomi']], Ise: [[1569, 'oda'], [1584, 'toyotomi']], Shima: [[1569, 'oda'], [1584, 'toyotomi']],
  Kii: [[1585, 'toyotomi']], Yamato: [[1560, 'miyoshi'], [1568, 'oda'], [1583, 'toyotomi']],
  Yamashiro: [[1493, 'hosokawa'], [1549, 'miyoshi'], [1568, 'oda'], [1583, 'toyotomi']],
  Settsu: [[1467, 'hosokawa'], [1549, 'miyoshi'], [1568, 'oda'], [1583, 'toyotomi']],
  Izumi: [[1467, 'hosokawa'], [1549, 'miyoshi'], [1568, 'oda'], [1583, 'toyotomi']], Kawachi: [[1560, 'miyoshi'], [1568, 'oda'], [1583, 'toyotomi']],
  Tanba: [[1467, 'hosokawa'], [1553, 'miyoshi'], [1565, ''], [1579, 'oda'], [1583, 'toyotomi']], Tango: [[1579, 'oda'], [1583, 'toyotomi']],
  /* the west */
  Harima: [[1580, 'oda'], [1583, 'toyotomi']], Tajima: [[1467, 'yamana'], [1580, 'oda'], [1583, 'toyotomi']],
  Inaba: [[1467, 'yamana'], [1573, 'mori'], [1581, 'oda'], [1583, 'toyotomi']], Hoki: [[1467, 'yamana'], [1524, 'amago'], [1566, 'mori']],
  Izumo: [[1486, 'amago'], [1566, 'mori']], Oki: [[1486, 'amago'], [1566, 'mori']], Iwami: [[1467, 'ouchi'], [1562, 'mori']],
  Mimasaka: [[1552, 'amago'], [1566, 'mori'], [1579, 'oda'], [1583, 'toyotomi']], Bizen: [[1579, 'oda'], [1583, 'toyotomi']],
  Bitchu: [[1575, 'mori']], Bingo: [[1467, 'yamana'], [1552, 'mori']], Aki: [[1552, 'mori']],
  Suo: [[1467, 'ouchi'], [1557, 'mori']], Nagato: [[1467, 'ouchi'], [1557, 'mori']],
  /* Shikoku */
  Awaji: [[1467, 'hosokawa'], [1549, 'miyoshi'], [1581, 'oda'], [1583, 'toyotomi']], Awa: [[1467, 'hosokawa'], [1553, 'miyoshi'], [1582, 'chosokabe'], [1585, 'toyotomi']],
  Sanuki: [[1467, 'hosokawa'], [1553, 'miyoshi'], [1584, 'chosokabe'], [1585, 'toyotomi']], Tosa: [[1575, 'chosokabe']], Iyo: [[1584, 'chosokabe'], [1585, 'toyotomi']],
  /* Kyushu */
  Buzen: [[1467, 'ouchi'], [1557, 'otomo'], [1587, 'toyotomi']], Chikuzen: [[1467, 'ouchi'], [1557, 'otomo'], [1586, 'shimazu'], [1587, 'toyotomi']],
  Chikugo: [[1467, 'otomo'], [1580, 'ryuzoji'], [1584, 'shimazu'], [1587, 'toyotomi']], Bungo: [[1467, 'otomo']],
  Hizen: [[1578, 'ryuzoji'], [1584, 'shimazu'], [1587, 'toyotomi']], Higo: [[1550, 'otomo'], [1584, 'shimazu'], [1587, 'toyotomi']],
  Hyuga: [[1577, 'shimazu'], [1587, 'toyotomi']], Osumi: [[1574, 'shimazu']], Satsuma: [[1467, 'shimazu']], Tsushima: [], Iki: [],
};

/* From 1590 every clan obeyed one man. In 1600 they split in two for the battle of Sekigahara; places left out were divided or stayed out. */
const EAST = ['Izu', 'Sagami', 'Musashi', 'Shimosa', 'Kazusa', 'Awa (Chiba)', 'Kozuke', 'Shimotsuke', 'Suruga', 'Totomi', 'Mikawa', 'Owari', 'Kai', 'Shinano', 'Echigo', 'Hida', 'Etchu', 'Noto', 'Kaga', 'Date', 'Kasai', 'Mogami', 'Nanbu', 'Tango', 'Iyo', 'Awa', 'Sanuki', 'Buzen'];
const WEST = ['Aizu', 'Sendo', 'Shonai', 'Mino', 'North Omi', 'Omi', 'Echizen', 'Wakasa', 'Settsu', 'Kawachi', 'Izumi', 'Yamashiro', 'Tanba', 'Tajima', 'Bizen', 'Mimasaka', 'Bitchu', 'Bingo', 'Aki', 'Suo', 'Nagato', 'Izumo', 'Iwami', 'Oki', 'Hoki', 'Tosa', 'Satsuma', 'Osumi', 'Hyuga', 'Hizen', 'Chikugo', 'Chikuzen', 'Bungo', 'Tsushima'];
for (const [name, list] of Object.entries(land)) {
  list.push([1590, 'unified'], [1600, EAST.includes(name) ? 'east' : WEST.includes(name) ? 'west' : ''], [1601, 'peace']);
}

export const SENGOKU = {
  from: 1467, to: 1602,
  file: '/history/japan-clans.json',
  title: 'Warring States',
  era: 'war', replaces: 'Japan', split: 1600,
  small: { name: 'Smaller lords', color: '#a39b88' },
  clans, land,
  /** Who mainly held a province in a year: a clan id, or '' for smaller lords. */
  holder(name, year) {
    let id = '';
    for (const [from, c] of land[name] || []) { if (from > year) break; id = c; }
    return id;
  },
};
