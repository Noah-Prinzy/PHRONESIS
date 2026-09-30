-- migrate:up
-- Each generation of the models people drive in Uganda, with its specs, from
-- the infoboxes of English Wikipedia articles (CC BY-SA 4.0: the article
-- travels with every row). A 2010 Premio and a 2004 Premio are different
-- cars; this is how he tells them apart. Written by the R pipeline.
create table car_generation (
  make text not null,
  model text not null,
  -- the generation as Wikipedia names it, e.g. "Second generation (T260)"
  generation text not null,
  model_code text,
  year_from int,
  -- null while still in production
  year_to int,
  -- as listed: engines, gearboxes and drive layouts are "; "-separated
  engine text,
  transmission text,
  layout text,
  wheelbase text,
  length text,
  width text,
  height text,
  weight text,
  article text not null,
  source_url text not null,
  license text not null default 'CC BY-SA 4.0',
  fetched_at timestamptz not null,
  content_hash text not null default '',
  primary key (make, model, generation)
);

create index car_generation_years_idx on car_generation (make, model, year_from);

-- migrate:down
drop table if exists car_generation;
