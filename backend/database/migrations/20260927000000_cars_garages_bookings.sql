-- migrate:up
-- Your car, the garages he can recommend, the bookings he makes, and your
-- conversation with him. Our own tables use snake_case; "user" is Better Auth's.

-- The car he looks after: learned in conversation ("my 2012 Premio").
create table car (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" (id) on delete cascade,
  make text not null,
  model text not null,
  year int,
  engine text,
  fuel text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index car_user_idx on car (user_id);

-- Garages. `sample` ones are made up for demonstrations and are never real businesses.
create table garage (
  id text primary key,
  name text not null,
  area text not null,
  -- Distance from central Kampala until we know where you are.
  distance_km numeric(4, 1) not null,
  rating numeric(2, 1) not null,
  reviews int not null default 0,
  -- Makes they know best, and the kinds of job they do.
  makes text[] not null default '{}',
  skills text[] not null default '{}',
  -- Their prices relative to a typical Kampala garage (1.0).
  price_factor numeric(3, 2) not null default 1.0,
  about text not null default '',
  sample boolean not null default true
);

create table booking (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" (id) on delete cascade,
  garage_id text not null references garage (id),
  car_id uuid references car (id) on delete set null,
  job text not null,
  slot timestamptz not null,
  estimate_ugx int,
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'done')),
  created_at timestamptz not null default now()
);
create index booking_user_idx on booking (user_id);
-- One car per garage per slot.
create unique index booking_slot_idx on booking (garage_id, slot) where status = 'booked';

-- Your conversation with him, as the app shows it (words, what you showed, his cards).
create table conversation (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" (id) on delete cascade,
  turns jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversation_user_idx on conversation (user_id, updated_at desc);

-- Sample garages for demonstrations: invented names, not real businesses.
insert into garage (id, name, area, distance_km, rating, reviews, makes, skills, price_factor, about) values
  ('kato-auto', 'Kato Auto Garage', 'Ntinda', 2.1, 4.8, 126, '{Toyota}', '{engine,brakes,suspension,cooling,electrical}', 1.00,
   'Toyota specialists; Premio and Allion work most weeks, common parts kept in stock.'),
  ('nile-motors', 'Nile Motor Works', 'Kireka', 6.4, 4.6, 88, '{Toyota,Nissan}', '{engine,gearbox,cooling}', 0.90,
   'Engine and gearbox rebuilds; slower, but the cheapest careful work in the east.'),
  ('kisementi-autocare', 'Kisementi Autocare', 'Kisementi', 3.0, 4.7, 214, '{Toyota,Subaru,Honda,Mazda}', '{engine,brakes,electrical,diagnostics}', 1.25,
   'Clean workshop with a diagnostic scanner; pricier, quick, good with warning lights.'),
  ('katwe-brakes', 'Katwe Brake & Clutch', 'Katwe', 3.8, 4.4, 301, '{}', '{brakes,clutch,suspension}', 0.80,
   'Brakes, clutches and shocks only, done fast and cheaply.'),
  ('mukono-shocks', 'Mukono Suspension Centre', 'Mukono', 21.0, 4.5, 64, '{Toyota,Nissan,Mitsubishi}', '{suspension,brakes,tyres}', 0.85,
   'Suspension and tyres; worth the drive for shocks and bushes.'),
  ('nakawa-electrics', 'Nakawa Auto Electrics', 'Nakawa', 4.5, 4.6, 97, '{}', '{electrical,battery,diagnostics}', 0.95,
   'Wiring, alternators, starters and batteries; reads fault codes.'),
  ('entebbe-road', 'Entebbe Road Service Station', 'Kajjansi', 14.0, 4.3, 52, '{Toyota,Nissan,Honda}', '{engine,brakes,cooling,service}', 0.95,
   'General servicing and repairs on the Entebbe road.');

-- migrate:down
drop table if exists conversation;
drop table if exists booking;
drop table if exists garage;
drop table if exists car;
