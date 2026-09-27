# Exporter scouting — import (FOB) price sources

Goal: Japanese used-car exporter prices to pair with local Jiji UGX prices
(import price vs. on-the-road price in Uganda). Checked 2026-09-27.

## Verdict: BE FORWARD (`beforward.jp`) is the build target

| Site | robots.txt | Crawlable? | Notes |
| --- | --- | --- | --- |
| **beforward.jp** | 200, only a few paths disallowed (none of them stock pages) | **Yes — all server-rendered** | Daily stocklist sitemaps; detail pages carry price in embedded JSON + a USD→UGX rate. Chosen. |
| goo-net-exchange.com | 200, `/car/` disallowed | Partially | Auction aggregator; blocked path covers listing pages. Backup via their sitemaps if needed. |
| sbt.co.jp | 200 but empty (no rules) | Unknown | Domain serves blank robots; site is heavily JS. Second choice. |
| tradecarview.com | connection failure | No | Unreachable from here (geo/dead). |
| japaneseusedcars.com | 301 loop | No | — |
| carfromjapan.com | 403 to bots | No | Rejected earlier. |

## BE FORWARD crawl path (validated with curl)

1. `https://www.beforward.jp/sitemap_index.xml` → `stocklist001.xml` …
   (thousands of `/stocklist/make=N/model=M/` category URLs, lastmod = today)
2. Category pages (750 KB SSR HTML) → vehicle detail URLs of the form
   `/toyota/hiace-van/ce953314/id/16838825/`
3. Vehicle detail pages (SSR) contain:
   - `"price": "11070"` — FOB price in USD, embedded in page JSON
   - `data-rate="3918.023434"` — the page's USD→UGX exchange rate
   - spec block (year, mileage, transmission, grade …)

The listing *grid* pages render prices with JavaScript (placeholders in the
HTML), so the pipeline should go sitemap → model page → **vehicle detail
page** for price, never the grid.

## Not built yet

`fetch_beforward.R` is deliberately not written: Jiji + knowledge feed the
first version of Phronesis, and BE FORWARD is a large crawl (thousands of
detail pages) that deserves its own rate-budgeted run window. This note is
the map for when we build it.
