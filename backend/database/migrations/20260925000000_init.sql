-- migrate:up
-- pgvector holds the embeddings the AI engine searches (car facts, parts prices, garages, listings).
create extension if not exists vector;

-- migrate:down
drop extension if exists vector;
