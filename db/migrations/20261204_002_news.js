/* Saved live headlines per country, so a slow or busy news source never empties the panel. */
export async function up(knex) {
  if (await knex.schema.hasTable('news_cache')) return;
  await knex.schema.createTable('news_cache', (t) => {
    t.string('iso3', 3).primary().references('iso3').inTable('countries').onDelete('CASCADE');
    t.text('articles_json', 'mediumtext').notNullable();
    t.string('scope', 10).notNullable();
    t.datetime('fetched_at').notNullable();
  });
}
export async function down(knex) {
  await knex.schema.dropTableIfExists('news_cache');
}
