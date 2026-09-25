# Data (R)

Scheduled batch jobs, never on the live path: scrape listings, garages and parts prices; clean them; fit price models; build the test sets that measure how well Phronesis answers. Results are written to Postgres, where the engine and the backend read them.

Dependencies are pinned with `renv` (`renv::init()` here on first use).
