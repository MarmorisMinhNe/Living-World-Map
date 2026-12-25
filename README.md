<div align="center">

<img src="client/public/logo.svg" alt="" width="96" height="96">

# Living World Map

**Spin the globe, click any country and see it live:<br>its people, economy, weather and news,<br>or go back in time and watch empires rise and fall.**

[![Live demo][badge-demo]][demo]
[![API docs][badge-docs]][docs]
[![Source][badge-source]][source]

[![Tests][badge-tests]][tests]
![Lighthouse accessibility: 100][badge-a11y]
![Lighthouse best practices: 100][badge-practices]
![Countries: 250][badge-countries]
![Last commit][badge-commit]
![Top language][badge-language]

![Vite 6][badge-vite]
![D3 7][badge-d3]
![Node.js 20+][badge-node]
![Express 5][badge-express]
![MySQL 8][badge-mysql]
![TiDB Cloud][badge-tidb]
![Vercel][badge-vercel]
![Cloudflare DNS][badge-cloudflare]

<img src="docs/images/globe.jpg" alt="The globe, half in daylight and half in night with city lights, with clouds, ships and planes" width="820">

</div>

**Contents:** [Features](#features) · [How it works](#how-it-works) · [Tests and quality](#tests-and-quality) · [API](#api) · [History mode](#history-mode-empires-through-time) · [Run it on your computer](#run-it-on-your-computer) · [Deploy to Vercel](#deploy-to-vercel) · [Database](#database) · [Folders](#folders) · [Data and credits](#data-and-credits)

## Features

**Explore the globe**

- Drag to turn, scroll to zoom, and hover a country for its name, capital and population.
- Search for a country, a place or coordinates such as `21.03, 105.85` (press `/` to start typing).
- Colour the map by population, wealth, life expectancy, inflation or city living, and replay any statistic from 2000 to today.
- See real day and night, with city lights, aurora, clouds, planes and ships. The sparkle button turns the decorations off.
- Zoom, decorations, day and night and whole-world buttons sit in one box at the left that folds away to a single button.

**Open a country**

- Live panel: population, GDP, life expectancy, inflation, weather, local time and exchange rates, in the colours of its flag.
- Trend charts since 2000, "Did you know?" facts, local news outlets and live headlines.
- Compare two countries side by side, or drag a country's outline across the globe to see its true size.
- Show the country as a plain colour, its flag, or its nature: mountains, forests, deserts, rivers and lakes.
- Click the capital's star for a city card with a photo, facts, sunrise, sunset and weather.
- Favourites and recent countries are saved in your browser.

**Go further**

- **History:** watch empires grow and fall on a time slider. See [History mode](#history-mode-empires-through-time).
- **Places:** 60 places of interest, from Everest and Ha Long Bay to the Seven Wonders of the Ancient World.
- **Quiz:** find countries, name flags and capitals, and guess which is bigger, for the whole world or one region.

**Links you can share:** `/#VNM` opens Vietnam, `/#VNM-THA` compares it with Thailand, `/#place:everest` opens a place, and `/#empire:rome@117` opens Rome in 117 AD.

## How it works

```mermaid
flowchart LR
  B["Browser<br>Vite, D3, Canvas"] -->|/api| E["Express API<br>Vercel Function"]
  E <--> M[("MySQL<br>TiDB Cloud")]
  C["Vercel Cron<br>once a day"] --> E
  E --> S["World Bank, REST Countries,<br>Open-Meteo, ExchangeRate-API,<br>Google News, GDELT,<br>Wikipedia, Wikidata"]
```

The browser gets its data only from our own server. The server saves what it fetches in MySQL, and serves the saved copy if a source is down. None of the sources need an API key.

| Part | Tools |
| --- | --- |
| Frontend (`client/`) | JavaScript, Vite, D3, Canvas |
| Backend (`src/`) | JavaScript, Node.js, Express 5 |
| Database (`db/`) | MySQL via Knex and `mysql2`; TiDB Cloud in production |
| API docs (`client/docs/`) | OpenAPI 3.1, Swagger UI with our own colours and field tables |
| Daily refresh | Vercel Cron calling `/api/cron/refresh` |
| Tests (`test/`) | Vitest and Supertest, run on every push by GitHub Actions |
| Hosting | Vercel, with the domain and its DNS at Cloudflare |

## Tests and quality

- **Tests:** GitHub runs every test on each push, against a real MySQL database. The badge at the top shows the result of the latest run.
- **Lighthouse:** Google's page checker, which scores a page from 0 to 100. *Accessibility* is how well it works for everyone, such as people using a screen reader. *Best practices* covers safe, up-to-date code. The badges are the scores of the map page, measured on a production build in December 2026.

## API

A read-only JSON API that needs no key. **[Open the API docs][docs]** to read every field and try each route in the browser, or load [`openapi.json`](client/public/openapi.json) into Postman or another tool.

<a href="https://www.terradiscovery.dev/docs/"><img src="docs/images/api-docs.jpg" alt="The API docs page: every route on a deep blue page" width="820"></a>

```bash
curl https://www.terradiscovery.dev/api/countries/VNM/weather
```

| Route | Returns | Cache |
| --- | --- | --- |
| `GET /api/countries` | Every country with its latest statistics | 1 hour |
| `GET /api/countries/:iso3` | Full profile: facts, statistics, currencies with rates, neighbours, and how fresh each part is | 10 minutes |
| `GET /api/countries/:iso3/history` | Every saved year of each statistic | 1 hour |
| `GET /api/countries/:iso3/weather` | Current weather at the capital and its local time offset | 15 minutes |
| `GET /api/countries/:iso3/news` | Live headlines from Google News, or GDELT if that fails | 30 minutes |
| `GET /api/countries/:iso3/capital` | Capital city facts from Wikipedia and Wikidata | 1 week |
| `GET /api/stats/:key/history` | One statistic for every country and year. Keys: `pop`, `gdp`, `gdppc`, `life`, `infl`, `urban` | 1 hour |
| `GET /api/health` | Database status and the last successful fetch from each source | none |
| `GET /api/cron/refresh` | Runs the daily refresh. Needs `Authorization: Bearer $CRON_SECRET` | none |

`:iso3` is a 3-letter country code, such as `VNM`. Every error has the same shape:

```json
{ "error": "not_found", "message": "No country with code ZZZ." }
```

| Status | When |
| --- | --- |
| `400` | The country code or statistic key is badly formed |
| `401` | The refresh was called without the right secret |
| `404` | No such country, statistic or route |
| `503` | The database, or a live source with no saved copy, cannot be reached |

When you add or change a route, update `client/public/openapi.json` too. `npm test` fails if a route is missing from it.

## History mode (empires through time)

<img src="docs/images/rome.jpg" alt="The Roman Empire at its largest in 117 AD, with the time slider and the story panel" width="820">

The **History** button opens an empire on the globe. Rome is the first: drag the time slider from 753 BC to 476 AD (plus an epilogue for Eastern Rome to 1453) and the border changes every time it really changed, with the ruler, capital and land area of that year. Rome is told in 5 eras (the Kingdom, the Republic and Carthage, Caesar and the Civil Wars, the Pax Romana, Crisis and Fall), with about 40 events and people between them: battles, murders, a route for Hannibal's march, a gladiator explainer, "Myth or fact?" stamps for famous stories that are legend or disputed, and a "meanwhile elsewhere" arrow (Rome reaches Han China in 166 AD). Play runs through the whole history, and the menu beside it sets the speed from 0.25× to 4× (one choice for every play button, in `client/src/lib/speed.js`). Every era and event card has a **My notes** box where any visitor can write; notes autosave in that browser's localStorage (`wm:hnotes:<empire>:<era|event>:<id>`) until accounts exist. **Then and now** shows which of today's countries the empire covered, as ranges (an old border can be off a lot), and how many people live on that land today. Click any modern country while in History mode to see how much of it was Roman that year. Links like `#empire:rome@117` or `#empire:rome@-216:cannae` open a year or an event.

**Ancient Greece** is the second empire (1600 BC to 30 BC, epilogue to independence in 1830), told in 5 eras: the Bronze Age, city-states and colonies, the Persian Wars and Golden Age, Athens against Sparta, and Alexander and the Hellenistic world. Because Greece was never one state, it adds **city-state pins** (each with its coin symbol; in 431–404 BC their rings show Athens' side in blue and Sparta's in red), Alexander's march as a line that grows along the slider, and a **Gods & heroes** switch that puts 16 myths at the real places they are set, each with "Real place" / "Legend" / "True" stamps. Its panel looks like a black-figure vase, with Michelangelo's David in the header. Links like `#empire:greece@-480:salamis` or `#empire:greece@-480:minotaur` open an event or a myth.

**British Empire** is the third (1583 to 1997, epilogue to today), told in 5 eras and 25 events. The land has four colours for four kinds of rule, explained in a legend on the map. The **Independence flags** switch raises each country's flag in the year British rule ended (60 countries, from the USA in 1776 to Brunei in 1984); click a flag for how it happened. Every era has a "Who gained, who paid" box, and disputed numbers are given as ranges. Years are shown without "AD".

**Japan** is the fourth (540 to 1945, epilogue to today), told in 5 eras and 26 events. The **Warring States** switch colours each old province by the clan that mainly held it, and the colours change hands year by year from 1467 to 1602 (it is approximate: many provinces were shared). While Japan was closed to the world (1641–1853) the rest of the globe goes dark by itself, and four glowing gates mark the places where outsiders could still trade. From 1868 five colours separate the home islands, the lands on the edge, colonies, wartime occupation, and French Indochina with Japanese troops inside. Its panel is a light paper scroll with Hokusai's Great Wave.

**China** is the fifth (1600 BC to today), told in 7 eras and 26 events. China keeps breaking apart and joining up again, so that is what the map shows. When one dynasty holds the heartland the land is gold, with the dynasty's name in big letters; lands beyond it that were ruled from China are teal. When it breaks, every state has its own colour and name, from the seven Warring States to the Three Kingdoms, the Song and the Jin. A strip above the slider shows the whole pattern: gold for one China, striped for many. From 1950 Taiwan has its own colour. Its panel is ink black and gold with a dragon from Chen Rong's *Nine Dragons* (1244).

| File | What it is |
| --- | --- |
| `client/src/history/rome.js` | **The words.** Eras, events, people, rulers, capitals. Every era and event has factual text in `note` (and `legacy` for eras); a new one left empty shows a dashed "Still to write" box |
| `client/src/history/greece.js` | **Greece's words:** eras, events, `cities` (city-state pins and cards), `myths` (Gods & heroes pins, no year) |
| `client/src/history/britain.js`, `independence.js` | **Britain's words:** eras, events, the colour `legend`, and the countries that left with their year and story (`flags`) |
| `client/src/history/japan.js` | **Japan's words:** eras, events, the colour `legend`, the four trading gates (`doors`) and the countries with Japanese troops inside (`hosted`) |
| `client/src/history/sengoku.js`, `client/public/history/japan-clans.json` | The Warring States: the clans, and who held each province from which year. The province shapes are merged from today's municipalities ([jpn-atlas](https://www.npmjs.com/package/jpn-atlas), from Global Map Japan by the Geospatial Information Authority of Japan) with `scripts/build-clans.py` |
| `client/src/history/china.js` | **China's words:** eras, events, the colour of every state, the dynasty names (`dynasties`) and the one-or-many strip (`pulse`) |
| `client/src/history/history.js` | The mode itself: slider, play, cards, visitor notes, drawing on the globe, and each empire's panel art (`ART`) |
| `client/src/history/model.js` | The sums (which border is in force, share ranges, people today), tested in `test/history.test.js` |
| `client/public/history/rome-borders.json`, `greece-borders.json`, `britain-borders.json`, `japan-borders.json`, `china-borders.json` | Borders made by `node scripts/build-history.mjs` (one empire: `--only greece`) from [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) (Seshat Global History Databank, CC BY 4.0). Run it again only to add an empire or change the detail |
| `client/src/history/roman-art.js`, `client/public/history/art/caesar-bust.webp` | Rome's panel look: green laurels and the Greek-key band (SVG), and Caesar's bust, cut out from the Met's public-domain photo of Andrea Ferrucci's *Julius Caesar* (about 1512–14) |
| `client/src/history/greek-art.js`, `client/public/history/art/david-head-v2.webp` | Greece's vase look: the head of Michelangelo's *David* (cut out like Caesar), the black Greek-key band, and the black medallions of myth cards (SVG). The laurels are Rome's green ones |
| `client/src/history/british-art.js`, `client/public/history/art/penny-black.webp` | Britain's look: the Penny Black stamp of 1840 (public domain, Wikimedia Commons) on a header with a perforated edge |
| `client/src/history/japanese-art.js`, `client/public/history/art/great-wave.webp` | Japan's look: Hokusai's *Under the Wave off Kanagawa*, about 1830–32 (public domain, Wikimedia Commons), and a red name seal |
| `client/src/history/chinese-art.js`, `client/public/history/art/ink-dragon.webp` | China's look: one of Chen Rong's *Nine Dragons*, 1244, Museum of Fine Arts, Boston (public domain, Wikimedia Commons), and a red name seal |

## Run it on your computer

You need Node.js 20 or newer and a MySQL 8 database (MariaDB works too).

```bash
npm install
cp .env.example .env          # then put your MySQL connection in DATABASE_URL
npm run db:seed               # creates the tables and loads every country (about a minute)
npm run dev                   # API on :3001, site on http://localhost:5173, API docs on http://localhost:5173/docs/
```

Create the database first. Either run `db/schema.sql` in MySQL (it creates the database and all 11 tables), or just `CREATE DATABASE worldmap;` and let `npm run db:seed` create the tables. Both work, in either order.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the site into `dist/` |
| `npm start` | Serves the API and the built site on one port (3001) |
| `npm run db:migrate` | Creates or updates the tables only |
| `npm run refresh` | Runs the daily refresh by hand (`-- --force` refreshes everything) |
| `npm test` | Runs the tests. Set `TEST_DATABASE_URL` to an empty throwaway database to include the API tests |

No internet? `node test/mock-sources.js` starts a fake version of the data sources and prints the `*_URL` variables to point the app at it.

## Deploy to Vercel

1. Push this folder to a GitHub repository and import it in Vercel with the **Vite** preset. `vercel.json` builds the site into `dist/` (served from Vercel's CDN) and sends every `/api/...` request to `api/index.js`, which runs the Express app from `src/`.
2. Create the database: in the Vercel Marketplace add **TiDB Cloud** (free Starter plan) to the project. When it asks, pick or create a cluster, create a database called `worldmap`, and choose the **General** framework. It adds `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD` and `TIDB_DATABASE` to the project, which the server reads directly (a `DATABASE_URL` works too).
3. In the Vercel project settings, add `CRON_SECRET` (any long random string).
4. Load the data once from your computer: copy those five `TIDB_...` values from Vercel (Settings, Environment Variables) into your `.env` in place of `DATABASE_URL`, then run `npm run db:seed`. Put your local `DATABASE_URL` back afterwards for local work.
5. Deploy. The cron in `vercel.json` runs once a day at 20:00 UTC (3 AM in Vietnam), which the free Hobby plan allows.

## Database

Eleven tables in three groups. Everything about a country hangs off its 3-letter code, `iso3`. The diagram shows the main columns; [`db/schema.sql`](db/schema.sql) has them all.

```mermaid
erDiagram
  countries ||--o{ country_borders : "has neighbours"
  countries ||--o{ country_currencies : uses
  currencies ||--o{ country_currencies : "used in"
  currencies ||..o{ exchange_rates : "has a daily rate"
  countries ||--o{ indicator_values : has
  indicators ||--o{ indicator_values : describes
  countries ||--o| weather_current : "has latest"
  countries ||--o| news_cache : "has latest"
  countries ||--o| capital_cache : "has latest"

  countries {
    char iso3 PK
    varchar name
    varchar capital
    varchar region
    bigint population
  }
  currencies {
    char code PK
    varchar name
    varchar symbol
  }
  exchange_rates {
    char currency_code PK
    date as_of_date PK
    double rate_per_usd
  }
  indicators {
    varchar code PK
    varchar key UK
    varchar name
    varchar unit
  }
  indicator_values {
    char iso3 PK, FK
    varchar indicator_code PK, FK
    smallint year PK
    double value
  }
```

**Country facts,** refreshed when older than 7 days

| Table | Holds |
| --- | --- |
| `countries` | Names, capital, region, area, languages, flag, calling code |
| `currencies` | Name and symbol of each currency |
| `country_currencies` | Which country uses which currency |
| `country_borders` | Land neighbours |

**Numbers over time,** refreshed daily

| Table | Holds |
| --- | --- |
| `indicators` | The six World Bank statistics and their units |
| `indicator_values` | One value per country, statistic and year since 2000 |
| `exchange_rates` | One rate per currency per day, against the US dollar |

**Saved copies,** fetched when someone opens a country

| Table | Holds | Kept for |
| --- | --- | --- |
| `weather_current` | Latest weather | 15 minutes |
| `news_cache` | Latest headlines | 30 minutes |
| `capital_cache` | Capital city facts from Wikipedia and Wikidata | 1 week |

The eleventh table, `source_fetches`, logs every call to an outside source.

## Folders

```
client/                 the website (Vite)
  index.html            the map page
  docs/                 the API docs page (Swagger UI)
  public/               files served as they are
    openapi.json        description of the API, read by the docs page
    maps/               country shapes (detailed and light)
    flags/              flag images
    nature/             land, rivers and lakes for the Nature look
  src/
    main.js             starts the page and wires everything together
    globe/              the globe and what is drawn on it
      globe.js            turning, zooming, countries, night, labels, markers
      outline.js          fast outlines drawn while the globe moves
      highlight.js        the picked country as colour, flag or nature
      decor.js            stars, nebula, city lights, aurora, planes, ships
      clouds.js           drifting clouds
    panels/             the cards beside the globe
      panel.js            country panel
      capital.js          capital city card
      charts.js           trend charts
      facts.js            "Did you know?" facts
      quiz.js             quiz
    data/               fixed lists: places of interest, flag colours, news outlets
    lib/                small helpers: API calls, saved favourites, colours, formatting
    styles/             one stylesheet per part, loaded in order by index.css
src/                    the server (Express)
  routes/               the /api routes
  services/             reading and refreshing country data
  sources/              one file per outside data source
api/index.js            runs the server as one Vercel Function
db/                     MySQL schema and migrations
data/                   bundled country facts used when REST Countries is down
scripts/                seed, refresh, migrate, and one-off data builders
.github/workflows/      runs the tests on every push
test/                   tests and a fake version of the data sources
```

## Data and credits

| Source | Used for |
| --- | --- |
| [REST Countries](https://restcountries.com) | Country facts |
| [World Bank](https://data.worldbank.org) | Statistics since 2000 |
| [Open-Meteo](https://open-meteo.com) | Weather |
| [ExchangeRate-API](https://www.exchangerate-api.com) | Exchange rates |
| Google News RSS, [GDELT DOC API](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) | Headlines |
| [Wikipedia](https://www.wikipedia.org), [Wikidata](https://www.wikidata.org) | Capital cities |

The bundled `data/countries-fallback.json` (from [mledoze/countries](https://github.com/mledoze/countries), ODbL) fills in country facts if REST Countries is down. Its capital coordinates (`cll`, used for city lights and flights) come from Natural Earth populated places (public domain). Flag images in `client/public/flags/` come from [flag-icons](https://github.com/lipis/flag-icons) (MIT); `scripts/build-flag-palette.cjs` measures their main colours into `client/src/data/flag-palette.json`, which colours each country's panel. Map shapes in `client/public/maps/countries-50m.json` and `countries-110m.json` (a lighter copy drawn while the globe moves) come from [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth, public domain).

The picked country can be shown in its plain colour, with its flag, or as **Nature** (the switch at the bottom left). Nature draws mountains, forests, deserts, fields, wetlands, rivers, lakes and the highest peak inside the country, from `client/public/nature/` (one small file per country plus `water.json`). `scripts/build-nature.mjs` makes those files from Natural Earth regions, peaks, rivers and lakes (public domain) and the Köppen-Geiger climate map 1986-2010 (Rubel et al. 2016, via [kgcpy](https://github.com/cwru-sdle/kgcpy)); run `node scripts/build-nature.mjs` again only if you change the map shapes.

<!-- Badges and addresses. If the address changes, update it in [demo], [docs] and [badge-demo] here, and in the picture link and curl example under "API". -->
[demo]: https://www.terradiscovery.dev
[docs]: https://www.terradiscovery.dev/docs/
[source]: https://github.com/MarmorisMinhNe/Living-World-Map
[tests]: https://github.com/MarmorisMinhNe/Living-World-Map/actions/workflows/test.yml

[badge-demo]: https://img.shields.io/badge/live_demo-terradiscovery.dev-177a50?style=for-the-badge&logo=googlechrome&logoColor=white&labelColor=0b2a40
[badge-docs]: https://img.shields.io/badge/api_docs-Swagger_UI-1b6ca8?style=for-the-badge&logo=swagger&logoColor=white&labelColor=0b2a40
[badge-source]: https://img.shields.io/badge/source-GitHub-14507a?style=for-the-badge&logo=github&logoColor=white&labelColor=0b2a40
[badge-tests]: https://img.shields.io/github/actions/workflow/status/MarmorisMinhNe/Living-World-Map/test.yml?branch=main&label=tests&logo=vitest&logoColor=white&labelColor=0b2a40
[badge-a11y]: https://img.shields.io/badge/Lighthouse_accessibility-100-177a50?logo=lighthouse&logoColor=white&labelColor=0b2a40
[badge-practices]: https://img.shields.io/badge/Lighthouse_best_practices-100-177a50?logo=lighthouse&logoColor=white&labelColor=0b2a40
[badge-countries]: https://img.shields.io/badge/countries-250-1b6ca8?labelColor=0b2a40
[badge-commit]: https://img.shields.io/github/last-commit/MarmorisMinhNe/Living-World-Map?color=1b6ca8&labelColor=0b2a40
[badge-language]: https://img.shields.io/github/languages/top/MarmorisMinhNe/Living-World-Map?color=1b6ca8&labelColor=0b2a40
[badge-vite]: https://img.shields.io/badge/Vite-6-14507a?logo=vite&logoColor=white&labelColor=0b2a40
[badge-d3]: https://img.shields.io/badge/D3-7-14507a?logo=d3&logoColor=white&labelColor=0b2a40
[badge-node]: https://img.shields.io/badge/Node.js-20+-14507a?logo=nodedotjs&logoColor=white&labelColor=0b2a40
[badge-express]: https://img.shields.io/badge/Express-5-14507a?logo=express&logoColor=white&labelColor=0b2a40
[badge-mysql]: https://img.shields.io/badge/MySQL-8-14507a?logo=mysql&logoColor=white&labelColor=0b2a40
[badge-tidb]: https://img.shields.io/badge/TiDB_Cloud-production-14507a?logo=tidb&logoColor=white&labelColor=0b2a40
[badge-vercel]: https://img.shields.io/badge/Vercel-hosting-14507a?logo=vercel&logoColor=white&labelColor=0b2a40
[badge-cloudflare]: https://img.shields.io/badge/Cloudflare-DNS-14507a?logo=cloudflare&logoColor=white&labelColor=0b2a40
