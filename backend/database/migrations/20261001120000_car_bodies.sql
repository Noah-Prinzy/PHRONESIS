-- migrate:up
-- What kind of car each model is, so a car whose own 3D shape hasn't been made
-- yet is shown as the right kind of car: a Harrier as an SUV, a Noah as a
-- minivan. Each body type borrows the shape of one common car of that type.
create table car_body (
  make text not null,
  model text not null,
  -- saloon, hatchback, wagon, suv, minivan, pickup, van
  body text not null,
  primary key (make, model)
);

create table body_shape (
  body text primary key,
  -- the car whose shape stands for the type (a row in car_shape once it's made)
  make text not null,
  model text not null,
  generation text not null
);

insert into car_body (make, model, body) values
  ('Toyota', 'Premio', 'saloon'), ('Toyota', 'Allion', 'saloon'), ('Toyota', 'Harrier', 'suv'),
  ('Toyota', 'Noah', 'minivan'), ('Toyota', 'Wish', 'minivan'), ('Toyota', 'Corolla', 'saloon'),
  ('Toyota', 'Fielder', 'wagon'), ('Toyota', 'Axio', 'saloon'), ('Toyota', 'Spacio', 'minivan'),
  ('Toyota', 'RunX', 'hatchback'), ('Toyota', 'RAV4', 'suv'), ('Toyota', 'Vitz', 'hatchback'),
  ('Toyota', 'IST', 'hatchback'), ('Toyota', 'Probox', 'wagon'), ('Toyota', 'Succeed', 'wagon'),
  ('Toyota', 'Land Cruiser', 'suv'), ('Toyota', 'Land Cruiser Prado', 'suv'), ('Toyota', 'Mark X', 'saloon'),
  ('Toyota', 'Ipsum', 'minivan'), ('Toyota', 'Voxy', 'minivan'), ('Toyota', 'Passo', 'hatchback'),
  ('Toyota', 'Raum', 'minivan'), ('Toyota', 'Sienta', 'minivan'), ('Toyota', 'Vanguard', 'suv'),
  ('Toyota', 'Hilux', 'pickup'), ('Toyota', 'Crown', 'saloon'), ('Toyota', 'Camry', 'saloon'),
  ('Toyota', 'Belta', 'saloon'), ('Toyota', 'Rush', 'suv'), ('Toyota', 'Caldina', 'wagon'),
  ('Toyota', 'Estima', 'minivan'), ('Toyota', 'Alphard', 'minivan'), ('Toyota', 'Kluger', 'suv'),
  ('Toyota', 'Avensis', 'saloon'), ('Toyota', 'Platz', 'saloon'), ('Toyota', 'Porte', 'hatchback'),
  ('Toyota', 'Ractis', 'hatchback'), ('Toyota', 'TownAce', 'van'), ('Toyota', 'Starlet', 'hatchback'),
  ('Toyota', 'Hiace', 'van'),
  ('Nissan', 'X-Trail', 'suv'), ('Nissan', 'Note', 'hatchback'), ('Nissan', 'Tiida', 'hatchback'),
  ('Nissan', 'March', 'hatchback'), ('Nissan', 'Dualis', 'suv'), ('Nissan', 'Serena', 'minivan'),
  ('Nissan', 'Murano', 'suv'), ('Nissan', 'Navara', 'pickup'), ('Nissan', 'Patrol', 'suv'),
  ('Nissan', 'Wingroad', 'wagon'), ('Nissan', 'Juke', 'suv'),
  ('Subaru', 'Forester', 'suv'), ('Subaru', 'Impreza', 'hatchback'), ('Subaru', 'Legacy', 'saloon'),
  ('Subaru', 'Outback', 'wagon'), ('Subaru', 'XV', 'suv'), ('Subaru', 'Exiga', 'minivan'),
  ('Mitsubishi', 'Pajero', 'suv'), ('Mitsubishi', 'Outlander', 'suv'), ('Mitsubishi', 'RVR', 'suv'),
  ('Mitsubishi', 'Colt', 'hatchback'),
  ('Mercedes-Benz', 'C-Class', 'saloon'), ('Mercedes-Benz', 'E-Class', 'saloon'), ('Mercedes-Benz', 'M-Class', 'suv'),
  ('Mercedes-Benz', 'S-Class', 'saloon'), ('Mercedes-Benz', 'A-Class', 'hatchback'), ('Mercedes-Benz', 'G-Class', 'suv'),
  ('BMW', 'X5', 'suv'), ('BMW', 'X3', 'suv'), ('BMW', 'X1', 'suv'), ('BMW', '3 Series', 'saloon'),
  ('Honda', 'Fit', 'hatchback'), ('Honda', 'CR-V', 'suv'), ('Honda', 'Odyssey', 'minivan'), ('Honda', 'Vezel', 'suv'),
  ('Mazda', 'Demio', 'hatchback'), ('Mazda', 'Axela', 'hatchback'), ('Mazda', 'Atenza', 'saloon'), ('Mazda', 'CX-5', 'suv'),
  ('Volkswagen', 'Golf', 'hatchback'), ('Volkswagen', 'Passat', 'saloon'), ('Volkswagen', 'Touareg', 'suv'),
  ('Volkswagen', 'Tiguan', 'suv'), ('Volkswagen', 'Polo', 'hatchback'),
  ('Land Rover', 'Range Rover', 'suv'), ('Land Rover', 'Range Rover Sport', 'suv'), ('Land Rover', 'Range Rover Evoque', 'suv'),
  ('Land Rover', 'Discovery', 'suv'), ('Land Rover', 'Freelander', 'suv'), ('Land Rover', 'Defender', 'suv'),
  ('Ford', 'Ranger', 'pickup'), ('Ford', 'Escape', 'suv'), ('Ford', 'Explorer', 'suv'), ('Ford', 'Everest', 'suv'),
  ('Lexus', 'RX', 'suv'), ('Lexus', 'GX', 'suv'), ('Lexus', 'LX', 'suv'),
  ('Suzuki', 'Escudo', 'suv'), ('Suzuki', 'Swift', 'hatchback'),
  ('Isuzu', 'D-Max', 'pickup'), ('Isuzu', 'MU-X', 'suv'),
  ('Kia', 'Sportage', 'suv');

-- One common car of each type, whose photo shows that body plainly.
insert into body_shape (body, make, model, generation) values
  ('saloon', 'Toyota', 'Premio', 'Second generation (T260)'),
  ('hatchback', 'Toyota', 'Vitz', 'Second generation (XP90)'),
  ('wagon', 'Toyota', 'Probox', 'Toyota Probox (XP50)'),
  ('suv', 'Toyota', 'Land Cruiser Prado', 'Fourth generation'),
  ('minivan', 'Toyota', 'Noah', 'Second generation'),
  ('pickup', 'Toyota', 'Hilux', 'Eighth generation'),
  ('van', 'Toyota', 'Hiace', 'Fifth generation');

-- migrate:down
drop table if exists body_shape;
drop table if exists car_body;
