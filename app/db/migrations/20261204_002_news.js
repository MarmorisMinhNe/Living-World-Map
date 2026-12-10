/* Saved live headlines per country, so a slow or busy news source never empties the panel. */
export async function up(knex) {
  /* It only holds saved copies, so a half-made table from an earlier failed run is simply replaced. */
  await knex.schema.dropTableIfExists('news_cache');
  await knex.schema.createTable('news_cache', (t) => {
    /* CHAR(3) exactly like countries.iso3: TiDB refuses a foreign key between CHAR and VARCHAR */
    t.specificType('iso3', 'CHAR(3)').primary().references('iso3').inTable('countries').onDelete('CASCADE');
    t.text('articles_json', 'mediumtext').notNullable();
    t.string('scope', 10).notNullable();
    t.datetime('fetched_at').notNullable();
  });
}
export async function down(knex) {
  await knex.schema.dropTableIfExists('news_cache');
}
