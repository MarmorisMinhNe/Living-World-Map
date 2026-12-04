// Parses the flag colour list as JSON text (no code from the package is executed) and keys it by ISO3.
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8').replace(/^\s*module\.exports\s*=\s*/, '').replace(/;\s*$/, '');
const list = JSON.parse(src);
const countries = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const idx = new Map();
for (const c of countries) for (const n of [c.n, c.o, ...(c.alt || [])]) if (n) idx.set(norm(n), c.c3);
const manual = { 'congo': 'COG', 'democraticrepublicofthecongo': 'COD', 'congodemocraticrepublic': 'COD', 'congorepublic': 'COG', 'ivorycoast': 'CIV', 'cotedivoire': 'CIV', 'unitedstates': 'USA', 'unitedkingdom': 'GBR', 'southkorea': 'KOR', 'northkorea': 'PRK', 'korearepublic': 'KOR', 'vatican': 'VAT', 'vaticancity': 'VAT', 'easttimor': 'TLS', 'micronesia': 'FSM', 'burma': 'MMR', 'swaziland': 'SWZ', 'macedonia': 'MKD', 'czechrepublic': 'CZE', 'capeverde': 'CPV', 'gambia': 'GMB', 'thegambia': 'GMB', 'bahamas': 'BHS', 'thebahamas': 'BHS', 'palestine': 'PSE', 'kosovo': 'UNK', 'taiwan': 'TWN', 'russia': 'RUS', 'syria': 'SYR', 'laos': 'LAO', 'vietnam': 'VNM', 'iran': 'IRN', 'moldova': 'MDA', 'tanzania': 'TZA', 'bolivia': 'BOL', 'venezuela': 'VEN', 'brunei': 'BRN', 'saotomeandprincipe': 'STP', 'caboverde': 'CPV', 'republicofmacedonia': 'MKD', 'turkey': 'TUR' };
const out = {}, miss = [];
for (const f of list) {
  const k = norm(f.name);
  const c3 = manual[k] || idx.get(k);
  const colors = (f.colors || []).filter((x) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(x)).map((x) => x.length === 4 ? '#' + [...x.slice(1)].map((d) => d + d).join('') : x.toLowerCase());
  if (c3 && colors.length) out[c3] = [...new Set(colors)].slice(0, 6); else miss.push(f.name);
}
fs.writeFileSync(process.argv[4], JSON.stringify(out));
console.log('matched', Object.keys(out).length, 'missed', miss.length, miss.slice(0, 40).join(' | '));
