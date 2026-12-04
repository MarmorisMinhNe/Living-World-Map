/* Saved capital-city facts from Wikipedia and Wikidata. They change slowly, so they are kept for a week. */
export async function up(knex) {
  /* It only holds saved copies, so a half-made table from an earlier failed run is simply replaced. */
  await knex.schema.dropTableIfExists('capital_cache');
  await knex.schema.createTable('capital_cache', (t) => {
    /* CHAR(3) exactly like countries.iso3: TiDB refuses a foreign key between CHAR and VARCHAR */
    t.specificType('iso3', 'CHAR(3)').primary().references('iso3').inTable('countries').onDelete('CASCADE');
    t.text('info_json', 'mediumtext').notNullable();
    t.datetime('fetched_at').notNullable();
  });
}
export async function down(knex) {
  await knex.schema.dropTableIfExists('capital_cache');
}
