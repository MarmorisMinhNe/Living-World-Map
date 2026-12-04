-- Living World Map: MySQL 8 schema
-- Paste into MySQL Workbench, the TiDB Cloud SQL editor, or: mysql -u USER -p < db/schema.sql
-- Safe to run more than once (IF NOT EXISTS everywhere).
-- After this, `npm run db:seed` fills the tables from the outside sources.

CREATE DATABASE IF NOT EXISTS worldmap CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE worldmap;

-- 1. One row per country: names, capital, region, area, languages, flag. From REST Countries.
CREATE TABLE IF NOT EXISTS countries (
  iso3           CHAR(3)       NOT NULL,              -- 3-letter code, e.g. VNM
  iso2           CHAR(2)       NULL,                  -- 2-letter code, e.g. VN
  ccn3           CHAR(3)       NULL,                  -- number code, links the row to its shape on the map, e.g. 704
  name           VARCHAR(100)  NOT NULL,
  official_name  VARCHAR(200)  NULL,
  capital        VARCHAR(100)  NULL,
  capital_lat    DECIMAL(9,6)  NULL,
  capital_lon    DECIMAL(9,6)  NULL,
  center_lat     DECIMAL(9,6)  NULL,                  -- middle of the country, used when there is no capital
  center_lon     DECIMAL(9,6)  NULL,
  region         VARCHAR(40)   NULL,
  subregion      VARCHAR(60)   NULL,
  area_km2       DOUBLE        NULL,
  population     BIGINT        NULL,                  -- REST Countries figure, used if the World Bank has none
  languages      JSON          NULL,                  -- ["Vietnamese"]
  timezones      JSON          NULL,                  -- ["UTC+07:00"]
  flag_svg_url   VARCHAR(255)  NULL,
  flag_emoji     VARCHAR(16)   NULL,
  calling_code   VARCHAR(16)   NULL,
  un_member      BOOLEAN       NULL,
  independent    BOOLEAN       NULL,
  landlocked     BOOLEAN       NULL,
  drives_on      VARCHAR(8)    NULL,                  -- left or right
  source         VARCHAR(16)   NOT NULL DEFAULT 'fallback',  -- 'restcountries', or 'fallback' if REST Countries was down
  updated_at     DATETIME      NOT NULL,
  PRIMARY KEY (iso3),
  KEY countries_ccn3_index (ccn3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Every currency once, e.g. VND, Vietnamese dong, symbol. From REST Countries.
CREATE TABLE IF NOT EXISTS currencies (
  code    CHAR(3)      NOT NULL,
  name    VARCHAR(80)  NOT NULL,
  symbol  VARCHAR(16)  NULL,
  PRIMARY KEY (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Which country uses which currency (a country can use several, a currency can serve several countries).
CREATE TABLE IF NOT EXISTS country_currencies (
  iso3           CHAR(3) NOT NULL,
  currency_code  CHAR(3) NOT NULL,
  PRIMARY KEY (iso3, currency_code),
  CONSTRAINT country_currencies_iso3_foreign FOREIGN KEY (iso3) REFERENCES countries (iso3) ON DELETE CASCADE,
  CONSTRAINT country_currencies_currency_code_foreign FOREIGN KEY (currency_code) REFERENCES currencies (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Land neighbours, one row per shared border (VNM-KHM, VNM-CHN, VNM-LAO). Drives the "Neighbours" buttons.
CREATE TABLE IF NOT EXISTS country_borders (
  iso3           CHAR(3) NOT NULL,
  neighbour_iso3 CHAR(3) NOT NULL,
  PRIMARY KEY (iso3, neighbour_iso3),
  CONSTRAINT country_borders_iso3_foreign FOREIGN KEY (iso3) REFERENCES countries (iso3) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. The list of statistics we track. Filled once, by us (see the INSERT at the end).
CREATE TABLE IF NOT EXISTS indicators (
  code  VARCHAR(32)  NOT NULL,     -- World Bank code, e.g. SP.POP.TOTL
  `key` VARCHAR(16)  NOT NULL,     -- short name the API uses, e.g. pop
  name  VARCHAR(80)  NOT NULL,
  unit  VARCHAR(24)  NOT NULL,
  sort  SMALLINT     NOT NULL DEFAULT 0,
  PRIMARY KEY (code),
  UNIQUE KEY indicators_key_unique (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. The statistic values, one row per country, statistic and year. Old years are kept for future charts. From the World Bank.
CREATE TABLE IF NOT EXISTS indicator_values (
  iso3            CHAR(3)      NOT NULL,
  indicator_code  VARCHAR(32)  NOT NULL,
  year            SMALLINT     NOT NULL,
  value           DOUBLE       NOT NULL,
  fetched_at      DATETIME     NOT NULL,
  PRIMARY KEY (iso3, indicator_code, year),
  CONSTRAINT indicator_values_iso3_foreign FOREIGN KEY (iso3) REFERENCES countries (iso3) ON DELETE CASCADE,
  CONSTRAINT indicator_values_indicator_code_foreign FOREIGN KEY (indicator_code) REFERENCES indicators (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Latest weather per country (one row each, overwritten). Re-fetched from Open-Meteo when older than 15 minutes.
CREATE TABLE IF NOT EXISTS weather_current (
  iso3            CHAR(3)       NOT NULL,
  lat             DECIMAL(9,6)  NOT NULL,
  lon             DECIMAL(9,6)  NOT NULL,
  at_capital      BOOLEAN       NOT NULL,
  observed_at     VARCHAR(20)   NULL,      -- local time at the place, e.g. 2026-12-04T13:45
  temperature_c   FLOAT         NULL,
  feels_like_c    FLOAT         NULL,
  humidity_pct    FLOAT         NULL,
  wind_kmh        FLOAT         NULL,
  weather_code    SMALLINT      NULL,      -- WMO code, e.g. 2 = partly cloudy
  is_day          BOOLEAN       NULL,
  utc_offset_sec  INT           NULL,      -- used for the local clock
  timezone        VARCHAR(64)   NULL,
  fetched_at      DATETIME      NOT NULL,
  PRIMARY KEY (iso3),
  CONSTRAINT weather_current_iso3_foreign FOREIGN KEY (iso3) REFERENCES countries (iso3) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Exchange rates against the US dollar, one row per currency per day (history kept). From ExchangeRate-API.
CREATE TABLE IF NOT EXISTS exchange_rates (
  currency_code  CHAR(3)   NOT NULL,
  as_of_date     DATE      NOT NULL,
  rate_per_usd   DOUBLE    NOT NULL,      -- e.g. 25410.5 for VND
  fetched_at     DATETIME  NOT NULL,
  PRIMARY KEY (currency_code, as_of_date),
  KEY exchange_rates_as_of_date_index (as_of_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Log of every call to an outside site: which one, did it work, how long it took. For /api/health and debugging.
CREATE TABLE IF NOT EXISTS source_fetches (
  id           BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  source       VARCHAR(32)      NOT NULL,   -- restcountries, worldbank, openmeteo, rates
  target       VARCHAR(16)      NOT NULL,   -- a country code, or 'all'
  ok           BOOLEAN          NOT NULL,
  http_status  SMALLINT         NULL,
  error        VARCHAR(500)     NULL,
  duration_ms  INT              NOT NULL,
  started_at   DATETIME(3)      NOT NULL,
  PRIMARY KEY (id),
  KEY source_fetches_source_ok_started_at_index (source, ok, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The six statistics shown in the panel.
INSERT IGNORE INTO indicators (code, `key`, name, unit, sort) VALUES
  ('SP.POP.TOTL',       'pop',   'Population',       'people',      1),
  ('NY.GDP.MKTP.CD',    'gdp',   'GDP',              'current US$', 2),
  ('NY.GDP.PCAP.CD',    'gdppc', 'GDP per person',   'current US$', 3),
  ('SP.DYN.LE00.IN',    'life',  'Life expectancy',  'years',       4),
  ('FP.CPI.TOTL.ZG',    'infl',  'Inflation',        '% a year',    5),
  ('SP.URB.TOTL.IN.ZS', 'urban', 'Living in cities', '% of people', 6);

-- Saved live headlines per country (GDELT), refreshed on request at most every 30 minutes.
CREATE TABLE IF NOT EXISTS news_cache (
  iso3 VARCHAR(3) NOT NULL PRIMARY KEY,
  articles_json MEDIUMTEXT NOT NULL,
  scope VARCHAR(10) NOT NULL,
  fetched_at DATETIME NOT NULL,
  CONSTRAINT news_cache_iso3_foreign FOREIGN KEY (iso3) REFERENCES countries (iso3) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Saved capital-city facts from Wikipedia and Wikidata, kept for a week.
CREATE TABLE IF NOT EXISTS capital_cache (
  iso3 VARCHAR(3) NOT NULL PRIMARY KEY,
  info_json MEDIUMTEXT NOT NULL,
  fetched_at DATETIME NOT NULL,
  CONSTRAINT capital_cache_iso3_foreign FOREIGN KEY (iso3) REFERENCES countries (iso3) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
