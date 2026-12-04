/**
 * Initial schema for the Living World Map.
 * Every table is keyed on the 3-letter ISO country code (iso3), e.g. VNM for Vietnam.
 * Statistics and exchange rates keep history; weather keeps only the latest reading.
 */
export async function up(knex) {
  /* Skips tables that already exist, so this also works after running db/schema.sql by hand. */
  const create = async (name, build) => { if (!(await knex.schema.hasTable(name))) await knex.schema.createTable(name, build); };
  await create('countries', (t) => {
    t.specificType('iso3', 'CHAR(3)').primary();
    t.specificType('iso2', 'CHAR(2)').nullable();
    t.specificType('ccn3', 'CHAR(3)').nullable().index(); // ISO numeric code, links to the map shapes
    t.string('name', 100).notNullable();
    t.string('official_name', 200).nullable();
    t.string('capital', 100).nullable();
    t.decimal('capital_lat', 9, 6).nullable();
    t.decimal('capital_lon', 9, 6).nullable();
    t.decimal('center_lat', 9, 6).nullable();
    t.decimal('center_lon', 9, 6).nullable();
    t.string('region', 40).nullable();
    t.string('subregion', 60).nullable();
    t.double('area_km2').nullable();
    t.bigInteger('population').nullable(); // REST Countries figure, used when the World Bank has none
    t.json('languages').nullable();
    t.json('timezones').nullable();
    t.string('flag_svg_url', 255).nullable();
    t.string('flag_emoji', 16).nullable();
    t.string('calling_code', 16).nullable();
    t.boolean('un_member').nullable();
    t.boolean('independent').nullable();
    t.boolean('landlocked').nullable();
    t.string('drives_on', 8).nullable();
    t.string('source', 16).notNullable().defaultTo('fallback'); // 'restcountries' or 'fallback'
    t.datetime('updated_at').notNullable();
  });

  await create('currencies', (t) => {
    t.specificType('code', 'CHAR(3)').primary();
    t.string('name', 80).notNullable();
    t.string('symbol', 16).nullable();
  });

  await create('country_currencies', (t) => {
    t.specificType('iso3', 'CHAR(3)').notNullable().references('iso3').inTable('countries').onDelete('CASCADE');
    t.specificType('currency_code', 'CHAR(3)').notNullable().references('code').inTable('currencies').onDelete('CASCADE');
    t.primary(['iso3', 'currency_code']);
  });

  await create('country_borders', (t) => {
    t.specificType('iso3', 'CHAR(3)').notNullable().references('iso3').inTable('countries').onDelete('CASCADE');
    t.specificType('neighbour_iso3', 'CHAR(3)').notNullable();
    t.primary(['iso3', 'neighbour_iso3']);
  });

  await create('indicators', (t) => {
    t.string('code', 32).primary(); // World Bank code, e.g. SP.POP.TOTL
    t.string('key', 16).notNullable().unique(); // short name used by the API, e.g. pop
    t.string('name', 80).notNullable();
    t.string('unit', 24).notNullable();
    t.smallint('sort').notNullable().defaultTo(0);
  });

  await create('indicator_values', (t) => {
    t.specificType('iso3', 'CHAR(3)').notNullable().references('iso3').inTable('countries').onDelete('CASCADE');
    t.string('indicator_code', 32).notNullable().references('code').inTable('indicators').onDelete('CASCADE');
    t.smallint('year').notNullable();
    t.double('value').notNullable();
    t.datetime('fetched_at').notNullable();
    t.primary(['iso3', 'indicator_code', 'year']);
  });

  await create('weather_current', (t) => {
    t.specificType('iso3', 'CHAR(3)').primary().references('iso3').inTable('countries').onDelete('CASCADE');
    t.decimal('lat', 9, 6).notNullable();
    t.decimal('lon', 9, 6).notNullable();
    t.boolean('at_capital').notNullable();
    t.string('observed_at', 20).nullable(); // local time at the place, as Open-Meteo reports it
    t.float('temperature_c').nullable();
    t.float('feels_like_c').nullable();
    t.float('humidity_pct').nullable();
    t.float('wind_kmh').nullable();
    t.smallint('weather_code').nullable();
    t.boolean('is_day').nullable();
    t.integer('utc_offset_sec').nullable();
    t.string('timezone', 64).nullable();
    t.datetime('fetched_at').notNullable();
  });

  await create('exchange_rates', (t) => {
    t.specificType('currency_code', 'CHAR(3)').notNullable();
    t.date('as_of_date').notNullable();
    t.double('rate_per_usd').notNullable();
    t.datetime('fetched_at').notNullable();
    t.primary(['currency_code', 'as_of_date']);
    t.index(['as_of_date']);
  });

  await create('source_fetches', (t) => {
    t.bigIncrements('id');
    t.string('source', 32).notNullable();
    t.string('target', 16).notNullable(); // a country code, or 'all'
    t.boolean('ok').notNullable();
    t.smallint('http_status').nullable();
    t.string('error', 500).nullable();
    t.integer('duration_ms').notNullable();
    t.datetime('started_at', { precision: 3 }).notNullable();
    t.index(['source', 'ok', 'started_at']);
  });

  await knex('indicators').insert([
    { code: 'SP.POP.TOTL', key: 'pop', name: 'Population', unit: 'people', sort: 1 },
    { code: 'NY.GDP.MKTP.CD', key: 'gdp', name: 'GDP', unit: 'current US$', sort: 2 },
    { code: 'NY.GDP.PCAP.CD', key: 'gdppc', name: 'GDP per person', unit: 'current US$', sort: 3 },
    { code: 'SP.DYN.LE00.IN', key: 'life', name: 'Life expectancy', unit: 'years', sort: 4 },
    { code: 'FP.CPI.TOTL.ZG', key: 'infl', name: 'Inflation', unit: '% a year', sort: 5 },
    { code: 'SP.URB.TOTL.IN.ZS', key: 'urban', name: 'Living in cities', unit: '% of people', sort: 6 },
  ]).onConflict('code').ignore();
}

export async function down(knex) {
  for (const t of ['source_fetches', 'exchange_rates', 'weather_current', 'indicator_values', 'indicators',
    'country_borders', 'country_currencies', 'currencies', 'countries']) {
    await knex.schema.dropTableIfExists(t);
  }
}
