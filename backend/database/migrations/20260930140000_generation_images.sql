-- migrate:up
-- A photo of each generation (its Wikipedia infobox picture, kept on Wikimedia
-- Commons), so a 2008 Premio is shown as a 2008 Premio. Credit and licence
-- travel with it, as with car_image. Written by the R pipeline.
alter table car_generation
  add column image_file text,
  add column image_url text,
  add column image_width int,
  add column image_height int,
  add column image_page text,
  add column image_author text,
  add column image_license text;

-- migrate:down
alter table car_generation
  drop column if exists image_file,
  drop column if exists image_url,
  drop column if exists image_width,
  drop column if exists image_height,
  drop column if exists image_page,
  drop column if exists image_author,
  drop column if exists image_license;
