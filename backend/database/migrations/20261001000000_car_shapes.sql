-- migrate:up
-- The 3D shape of each generation, made from its photo (car_generation's picture)
-- with TRELLIS.2, for his hologram. The files are served by the web app at
-- /cars/<file>; as derivatives of the photos they carry the photographer's
-- credit and licence (mostly CC BY-SA). Written by scripts/car-shapes.
create table car_shape (
  make text not null,
  model text not null,
  generation text not null,
  -- e.g. "toyota-premio-t260.glb"
  file text not null,
  triangles int not null,
  bytes int not null,
  -- metres, along the car (x) and across it (z): { axleFront, axleRear, halfTrack }
  wheels jsonb,
  -- which end is the front: 1 = towards +x, -1 = towards -x (checked by eye)
  front smallint not null default 1,
  length_m numeric not null,
  photo_page text not null,
  photo_author text,
  photo_license text,
  made_with text not null default 'TRELLIS.2',
  made_at timestamptz not null default now(),
  primary key (make, model, generation)
);

-- migrate:down
drop table if exists car_shape;
