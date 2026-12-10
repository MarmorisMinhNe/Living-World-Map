import { describe, expect, it } from 'vitest';
import { mapCountry } from '../src/sources/restCountries.js';
import { mapRows } from '../src/sources/worldBank.js';
import { mapWeather } from '../src/sources/openMeteo.js';
import { mapRates } from '../src/sources/rates.js';

const vnFallback = { n: 'Vietnam', o: 'Socialist Republic of Vietnam', c2: 'VN', c3: 'VNM', id: '704', cap: ['Hanoi'], r: 'Asia', s: 'South-Eastern Asia', l: ['Vietnamese'], cur: [['VND', 'Vietnamese đồng', '₫']], a: 331212, f: '🇻🇳', ll: [16.17, 107.83], b: ['KHM', 'CHN', 'LAO'], un: true, ind: true, lk: false, cc: '+84' };

describe('REST Countries mapping', () => {
  it('uses the bundled record when the source gave nothing', () => {
    const { row, currencies, borders } = mapCountry(vnFallback, null);
    expect(row).toMatchObject({ iso3: 'VNM', ccn3: '704', name: 'Vietnam', capital: 'Hanoi', source: 'fallback', capital_lat: null });
    expect(currencies).toEqual([{ code: 'VND', name: 'Vietnamese đồng', symbol: '₫' }]);
    expect(borders).toEqual(['KHM', 'CHN', 'LAO']);
  });
  it('prefers live values and keeps only https flag links', () => {
    const { row } = mapCountry(vnFallback, { cca3: 'VNM', name: { common: 'Viet Nam', official: 'X' }, capitalInfo: { latlng: [21.03, 105.85] }, flags: { svg: 'javascript:alert(1)' }, idd: { root: '+8', suffixes: ['4'] }, population: 100 });
    expect(row).toMatchObject({ name: 'Viet Nam', capital_lat: 21.03, capital_lon: 105.85, flag_svg_url: null, calling_code: '+84', population: 100, source: 'restcountries' });
  });
});

describe('World Bank mapping', () => {
  it('drops empty values and renames Kosovo', () => {
    expect(mapRows([
      { countryiso3code: 'VNM', date: '2024', value: 5 },
      { countryiso3code: 'PRK', date: '2024', value: null },
      { countryiso3code: 'XKX', date: '2023', value: 2 },
      { countryiso3code: '', date: '2024', value: 1 },
    ])).toEqual([{ iso3: 'VNM', year: 2024, value: 5 }, { iso3: 'UNK', year: 2023, value: 2 }]);
  });
});

describe('Open-Meteo and rates mapping', () => {
  it('maps current weather', () => {
    expect(mapWeather({ utc_offset_seconds: 25200, timezone: 'Asia/Bangkok', current: { time: 't', temperature_2m: 24.3, is_day: 0, weather_code: 3 } }))
      .toMatchObject({ temperature_c: 24.3, is_day: false, weather_code: 3, utc_offset_sec: 25200 });
  });
  it('reads the rate date and rejects error replies', () => {
    expect(mapRates({ result: 'success', time_last_update_unix: 1796342400, rates: { VND: 25400, bad: 1, ZZZ: -1 } }))
      .toEqual({ asOfDate: '2026-12-04', rates: { VND: 25400 } });
    expect(() => mapRates({ result: 'error', 'error-type': 'quota' })).toThrow(/quota/);
  });
});
