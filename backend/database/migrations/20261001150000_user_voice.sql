-- migrate:up
-- Which of his voices each person chose (onboarding or Account); null is the default.
-- The ids are the engine's (ai-engine/phronesis/voice/voices.py).
alter table "user" add column voice text;

-- migrate:down
alter table "user" drop column if exists voice;
