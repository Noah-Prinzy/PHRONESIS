-- migrate:up
-- Facts the R batch pipeline (ai-engine/data/R) writes. The backend owns the
-- schema; R only ever writes rows here. R runs as scheduled batch jobs and is
-- never on the live path (docs/PLAN.md).

-- Used-car listings scraped from marketplaces (jiji.ug first). A listing that
-- stops appearing in scrapes goes stale via last_seen_at.
create table listing (
  source text not null,
  listing_id text not null,
  url text not null,
  title text not null,
  make text,
  model text,
  year int,
  price_ugx bigint,
  description text,
  attrs text,
  region text,
  query text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  content_hash text not null default '',
  primary key (source, listing_id)
);
create index listing_model_idx on listing (make, model, year);
create index listing_seen_idx on listing (last_seen_at desc);

-- Car models as Wikidata knows them: the taxonomy plus what production facts
-- it has (dates are Wikidata strings; the knowledge below carries the rest).
create table car_model (
  wikidata_id text primary key,
  label text not null,
  description text,
  manufacturer text,
  class text,
  body text,
  production_start text,
  production_end text,
  inception text,
  assembly text,
  fetched_at timestamptz not null,
  content_hash text not null default ''
);
create index car_model_make_idx on car_model (manufacturer, label);

-- Knowledge text for retrieval: model articles, the parts of a car, and how
-- cars are made. Chunking into pgvector happens in the engine, not here.
create table knowledge_doc (
  source text not null default 'wikipedia',
  title text not null,
  kind text not null check (kind in ('model', 'part', 'manufacturing')),
  content text not null,
  source_url text,
  license text,
  fetched_at timestamptz not null,
  content_hash text not null default '',
  primary key (source, title)
);
create index knowledge_doc_kind_idx on knowledge_doc (kind);

-- What ran and when: makes "is the data live?" answerable with one query.
create table data_run (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'failed')),
  detail jsonb not null default '{}'
);

-- migrate:down
drop table if exists data_run;
drop table if exists knowledge_doc;
drop table if exists car_model;
drop table if exists listing;
