-- migrate:up
-- What each conversation was about, in a line, written by the engine after it's
-- saved: its title in the Conversations list, and a one-sentence summary he
-- remembers it by in later conversations. summarized_turns is how long it was
-- when last summarized, so it's summarized again as it grows.
alter table conversation
  add column title text,
  add column summary text,
  add column summarized_turns int not null default 0;

-- migrate:down
alter table conversation
  drop column if exists title,
  drop column if exists summary,
  drop column if exists summarized_turns;
