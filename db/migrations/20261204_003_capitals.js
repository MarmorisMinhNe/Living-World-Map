/* Saved capital-city facts from Wikipedia and Wikidata. They change slowly, so they are kept for a week. */
export async function up(knex) {
  if (await knex.schema.hasTable('capital_cache')) return;
  await knex.schema.createTable('capital_cache', (t) => {
    t.string('iso3', 3).primary().references('iso3').inTable('countries').onDelete('CASCADE');
    t.text('info_json', 'mediumtext').notNullable();
    t.datetime('fetched_at').notNullable();
  });
}
export async function down(knex) {
  await knex.schema.dropTableIfExists('capital_cache');
}
