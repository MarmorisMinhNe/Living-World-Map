# Living World Map

An interactive spinning globe. Drag to turn it, scroll to zoom. Hover a country to see its name, capital and population; click it to zoom in and open a panel with live data: population, GDP, life expectancy, inflation, current weather in the capital, local time, and exchange rates. Colour the globe by population, wealth, life expectancy, inflation or city living, with a legend. Each panel takes its country's flag colours and shows trend charts since 2000. Compare two countries side by side, star favourites, and find recent countries by clicking the empty search box (saved in your browser until accounts exist). The globe shows real day and night. A time slider replays any statistic from 2000 to today. Each panel has "Did you know?" facts, local news outlets with live headlines, and a True size button to carry the country's outline anywhere on the globe. A quiz (whole world or one region) asks you to find countries, name flags and capitals, and guess which is bigger. The selected country's capital gets a star badge: click it for a city card with a Wikipedia photo and summary, population, area, height, founding year, local time, sunrise and sunset, weather and the nearest capitals. The Places button lists 60 places of interest in tabs with a filter box and a Surprise me button: extremes like Everest and the Mariana Trench, mysteries like the Bermuda Triangle, natural wonders like Ha Long Bay, and wonders of the world including the New 7 Wonders and the Seven Wonders of the Ancient World, each with a marker and a short card; links like `#place:everest` open one. A readout shows the coordinates under the pointer, and typing coordinates such as `21.03, 105.85` in the search box flies there. The top-left box folds away (press / to search). Behind the globe a faint purple nebula drifts slowly, with a few shimmering stars. Decorations follow the real sun: city lights at night, the sun's glint on the ocean, a starfield, aurora near the poles, planes on great-circle routes, a few ships on real shipping lanes, polar ice and drifting clouds (the sparkle button turns them off).

| Part | Tools |
| --- | --- |
| Frontend (`client/`) | JavaScript, Vite, D3, Canvas |
| Backend (`src/`) | JavaScript, Node.js, Express 5 |
| Database (`db/`) | MySQL via Knex and `mysql2` |
| Daily refresh | Vercel Cron calling `/api/cron/refresh` |
| Hosting | Vercel |

## Folders

```
client/                 the website (Vite)
  index.html
  public/               files served as they are
    maps/               country shapes (detailed and light)
    flags/              flag images
    nature/             land, rivers and lakes for the Nature look
  src/
    main.js             starts the page and wires everything together
    globe/              the globe and what is drawn on it
      globe.js            turning, zooming, countries, night, labels, markers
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
api/index.js            runs the server as one Vercel Function
  routes/               the /api routes
  services/             reading and refreshing country data
  sources/              one file per outside data source
db/                     MySQL schema and migrations
data/                   bundled country facts used when REST Countries is down
scripts/                seed, refresh, migrate, and one-off data builders
test/                   tests and a fake version of the data sources
```

Data comes from [REST Countries](https://restcountries.com), the [World Bank](https://data.worldbank.org), [Open-Meteo](https://open-meteo.com), [ExchangeRate-API](https://www.exchangerate-api.com) and, for live headlines, Google News RSS feeds with the [GDELT DOC API](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) as a fallback, and [Wikipedia](https://www.wikipedia.org) with [Wikidata](https://www.wikidata.org) for capital cities. None of them need an API key. The browser only talks to our server, which saves everything in MySQL and serves the saved copy if a source is down.

## History mode (empires through time)

The **History** button opens an empire on the globe. Rome is the first: drag the time slider from 753 BC to 476 AD (plus an epilogue for Eastern Rome to 1453) and the border changes every time it really changed, with the ruler, capital and land area of that year. Rome is told in 5 eras (the Kingdom, the Republic and Carthage, Caesar and the Civil Wars, the Pax Romana, Crisis and Fall), with about 40 events and people between them: battles, murders, a route for Hannibal's march, a gladiator explainer, "Myth or fact?" stamps for famous stories that are legend or disputed, and a "meanwhile elsewhere" arrow (Rome reaches Han China in 166 AD). Play runs the whole history in about 40 seconds. Every era and event card has a **My notes** box where any visitor can write; notes autosave in that browser's localStorage (`wm:hnotes:<empire>:<era|event>:<id>`) until accounts exist. **Then and now** shows which of today's countries the empire covered, as ranges (an old border can be off a lot), and how many people live on that land today. Click any modern country while in History mode to see how much of it was Roman that year. Links like `#empire:rome@117` or `#empire:rome@-216:cannae` open a year or an event.

**Ancient Greece** is the second empire (1600 BC to 30 BC, epilogue to independence in 1830), told in 5 eras: the Bronze Age, city-states and colonies, the Persian Wars and Golden Age, Athens against Sparta, and Alexander and the Hellenistic world. Because Greece was never one state, it adds **city-state pins** (each with its coin symbol; in 431–404 BC their rings show Athens' side in blue and Sparta's in red), Alexander's march as a line that grows along the slider, and a **Gods & heroes** switch that puts 16 myths at the real places they are set, each with "Real place" / "Legend" / "True" stamps. Its panel looks like a black-figure vase, with Michelangelo's David in the header. Links like `#empire:greece@-480:salamis` or `#empire:greece@-480:minotaur` open an event or a myth.

| File | What it is |
| --- | --- |
| `client/src/history/rome.js` | **The words.** Eras, events, people, rulers, capitals. Every era and event has factual text in `note` (and `legacy` for eras); a new one left empty shows a dashed "Still to write" box |
| `client/src/history/greece.js` | **Greece's words:** eras, events, `cities` (city-state pins and cards), `myths` (Gods & heroes pins, no year) |
| `client/src/history/history.js` | The mode itself: slider, play, cards, visitor notes, drawing on the globe, and each empire's panel art (`ART`) |
| `client/src/history/model.js` | The sums (which border is in force, share ranges, people today), tested in `test/history.test.js` |
| `client/public/history/rome-borders.json`, `greece-borders.json` | Borders made by `node scripts/build-history.mjs` (one empire: `--only greece`) from [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) (Seshat Global History Databank, CC BY 4.0). Run it again only to add an empire or change the detail |
| `client/src/history/roman-art.js`, `client/public/history/art/caesar-bust.webp` | Rome's panel look: green laurels and the Greek-key band (SVG), and Caesar's bust, cut out from the Met's public-domain photo of Andrea Ferrucci's *Julius Caesar* (about 1512–14) |
| `client/src/history/greek-art.js`, `client/public/history/art/david-head-v2.webp` | Greece's vase look: the head of Michelangelo's *David* (cut out like Caesar), the black Greek-key band, and the black medallions of myth cards (SVG). The laurels are Rome's green ones |

## Run it on your computer

You need Node.js 20 or newer and a MySQL 8 database (MariaDB works too).

```bash
npm install
cp .env.example .env          # then put your MySQL connection in DATABASE_URL
npm run db:seed               # creates the tables and loads every country (about a minute)
npm run dev                   # API on :3001, site on http://localhost:5173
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

Links: `/#VNM` opens Vietnam, `/#VNM-THA` opens a comparison.

No internet? `node test/mock-sources.js` starts a fake version of all four sources and prints the `*_URL` variables to point the app at it.

## Deploy to Vercel

1. Push this folder to a GitHub repository and import it in Vercel with the **Vite** preset. `vercel.json` builds the site into `dist/` (served from Vercel's CDN) and sends every `/api/...` request to `api/index.js`, which runs the Express app from `src/`.
2. Create the database: in the Vercel Marketplace add **TiDB Cloud** (free Starter plan) to the project. When it asks, pick or create a cluster, create a database called `worldmap`, and choose the **General** framework. It adds `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD` and `TIDB_DATABASE` to the project, which the server reads directly (a `DATABASE_URL` works too).
3. In the Vercel project settings, add `CRON_SECRET` (any long random string).
4. Load the data once from your computer: copy those five `TIDB_...` values from Vercel (Settings, Environment Variables) into your `.env` in place of `DATABASE_URL`, then run `npm run db:seed`. Put your local `DATABASE_URL` back afterwards for local work.
5. Deploy. The cron in `vercel.json` runs once a day at 20:00 UTC (3 AM in Vietnam), which the free Hobby plan allows.

## API

| Route | Returns | Cache |
| --- | --- | --- |
| `GET /api/countries` | Every country: code, name, capital, region, flag, latest value of each statistic | 1 hour |
| `GET /api/countries/:iso3/history` | Every saved year of each statistic, for the trend charts | 1 hour |
| `GET /api/countries/:iso3` | Full profile: facts, latest statistics, currencies with rates, neighbours, freshness of each part | 10 minutes |
| `GET /api/countries/:iso3/news` | Live headlines (Google News, else GDELT), saved for 30 minutes | 30 minutes |
| `GET /api/countries/:iso3/capital` | Capital city facts from Wikipedia and Wikidata, saved for a week | 1 day |
| `GET /api/stats/:key/history` | One statistic for every country and year, for the time slider | 1 hour |
| `GET /api/countries/:iso3/weather` | Current weather at the capital, local time offset | 15 minutes |
| `GET /api/health` | Database status, last successful fetch per source | none |
| `GET /api/cron/refresh` | Runs the refresh; needs `Authorization: Bearer $CRON_SECRET` | none |

## Database

Eleven tables, keyed on the 3-letter ISO code (`VNM`). See `db/migrations/` for the exact columns.

| Table | Holds | Refreshed |
| --- | --- | --- |
| `countries` | Facts: names, capital and its coordinates, region, area, languages, flag, calling code | When older than 7 days |
| `currencies`, `country_currencies` | Currencies and which countries use them | With the facts |
| `country_borders` | Land neighbours | With the facts |
| `indicators`, `indicator_values` | Six World Bank statistics, every year since 2000 kept | Daily (last 5 years); full history on seed |
| `exchange_rates` | Rate per US dollar, one row per currency per day | Daily |
| `weather_current` | Latest weather per country | On request, every 15 minutes at most |
| `news_cache` | Latest headlines per country | On request, every 30 minutes at most |
| `source_fetches` | Log of every call to an outside source | Every call |

The bundled `data/countries-fallback.json` (from [mledoze/countries](https://github.com/mledoze/countries), ODbL) fills in country facts if REST Countries is down. Its capital coordinates (`cll`, used for city lights and flights) come from Natural Earth populated places (public domain). Flag images in `client/public/flags/` come from [flag-icons](https://github.com/lipis/flag-icons) (MIT); `scripts/build-flag-palette.cjs` measures their main colours into `client/src/data/flag-palette.json`, which colours each country's panel. Map shapes in `client/public/maps/countries-50m.json` and `countries-110m.json` (a lighter copy drawn while the globe moves) come from [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth, public domain).

The picked country can be shown in its plain colour, with its flag, or as **Nature** (the switch at the bottom left). Nature draws mountains, forests, deserts, fields, wetlands, rivers, lakes and the highest peak inside the country, from `client/public/nature/` (one small file per country plus `water.json`). `scripts/build-nature.mjs` makes those files from Natural Earth regions, peaks, rivers and lakes (public domain) and the Köppen-Geiger climate map 1986-2010 (Rubel et al. 2016, via [kgcpy](https://github.com/cwru-sdle/kgcpy)); run `node scripts/build-nature.mjs` again only if you change the map shapes.
