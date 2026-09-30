# Data (R)

Scheduled batch jobs, never on the live path (docs/PLAN.md): scrape listings,
garages and parts prices; clean them; fit price models; build the test sets
that measure how well Phronesis answers. Results are written to Postgres,
where the engine and the backend read them.

## Layout

- `R/` — pipeline code: `http.R` (polite, cached, throttled fetching),
  `fetch_jiji.R` (used-car listings), `fetch_wiki.R` (Wikidata model facts +
  Wikipedia knowledge), `fetch_images.R` (a Wikimedia Commons picture of each
  common model, with author and licence for credit), `db.R` (idempotent
  upserts into Postgres).
- `scripts/` — `run_all.R` (fetch everything, land it in Postgres, record a
  `data_run` row), `build_training.R` (emit fine-tuning JSONL into
  `ai-engine/training/`), smoke tests.
- `data-raw/` — raw responses cache (gitignored; listings refresh daily,
  knowledge weekly-ish).
- `Dockerfile` — the `data-pipeline` compose service: loops run_all +
  build_training every `REFRESH_HOURS` (default 24).

## Running locally

```sh
Rscript scripts/run_all.R         # fetch + upsert (needs DATABASE_URL, Postgres on 5433)
Rscript scripts/build_training.R  # write ai-engine/training/*.jsonl
```

## Data notes

- Sources: jiji.ug (listings, third-party data), Wikidata (CC0), Wikipedia
  (CC BY-SA 4.0) and, later, BE FORWARD (export prices — see
  NOTES-exporters.md). Provenance (source_url, license) travels with every
  row and into the training sets.
- "Live" = scheduled idempotent refresh: upserts keyed on content hashes,
  `last_seen_at` marks listings that vanished, `data_run` records each run.
- A 404 from a source is a clean end-of-results (NULL), not an error.

Dependencies are pinned with `renv` (`renv::restore()` here on first use).
