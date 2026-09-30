-- migrate:up
-- A picture of each car model people drive in Uganda, from Wikimedia Commons
-- (the lead image of the model's Wikipedia article). The file stays on
-- Wikimedia; we keep where it is and who made it, because the licence (mostly
-- CC BY-SA) requires credit wherever it's shown. They're also the photos the
-- 3D shape of each car will be generated from. Written by the R pipeline.
create table car_image (
  make text not null,
  model text not null,
  -- the Commons file, e.g. "File:2007 Toyota Premio 01.jpg"
  file text not null,
  -- an 800 px wide copy, served by Wikimedia
  image_url text not null,
  width int,
  height int,
  -- the file's page on Commons: credit and licence live there
  page_url text not null,
  author text,
  license text,
  license_url text,
  article_url text,
  fetched_at timestamptz not null,
  content_hash text not null default '',
  primary key (make, model)
);

-- migrate:down
drop table if exists car_image;
