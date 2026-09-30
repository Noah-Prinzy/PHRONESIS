-- migrate:up
-- Official fuel consumption of the models people drive in Uganda, from the
-- lists Japan's transport ministry publishes each March of every car on sale
-- there (government open data, PDL 1.0). One row per version of a car in one
-- year's list. Lab figures: real driving uses more. Written by the R pipeline.
create table car_fuel (
  row_key text primary key,
  make text not null,
  model text not null,
  -- the year it was on sale (the list published the following March)
  on_sale int not null,
  -- the lab test: '10-15' (to ~2011), 'JC08', or 'WLTC' (from 2018, closest to real driving)
  test text not null,
  -- petrol, diesel or hybrid
  fuel text not null,
  chassis text,
  engine text,
  displacement_l numeric,
  drive text,
  transmission text,
  km_per_l_min numeric not null,
  km_per_l_max numeric not null,
  jp_name text,
  source_url text not null,
  license text not null,
  fetched_at timestamptz not null,
  content_hash text not null default ''
);

create index car_fuel_model_idx on car_fuel (make, model, on_sale);

-- migrate:down
drop table if exists car_fuel;
