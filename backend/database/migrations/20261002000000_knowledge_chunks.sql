-- migrate:up
-- Knowledge he can search by meaning: each article in knowledge_doc cut into passages (chunked
-- and embedded by the engine, ai-engine/phronesis/knowledge_index.py), found again by vector
-- search and full-text search together. Facts like prices and specs stay in their own tables.
create table knowledge_chunk (
  id bigserial primary key,
  source text not null,
  title text not null,
  kind text not null check (kind in ('model', 'part', 'manufacturing')),
  position int not null,
  heading text,
  content text not null,
  -- The hash of the knowledge_doc this came from: when the document changes, it is cut again.
  content_hash text not null,
  -- Which model made the vector, so a change of model means re-embedding, never guessing.
  embedding_model text not null,
  embedding vector(768) not null,
  fts tsvector generated always as (to_tsvector('english', coalesce(heading, '') || ' ' || content)) stored,
  source_url text,
  license text,
  foreign key (source, title) references knowledge_doc (source, title) on delete cascade,
  unique (source, title, position)
);
create index knowledge_chunk_embedding_idx on knowledge_chunk using hnsw (embedding vector_cosine_ops);
create index knowledge_chunk_fts_idx on knowledge_chunk using gin (fts);
create index knowledge_chunk_kind_idx on knowledge_chunk (kind);

-- migrate:down
drop table if exists knowledge_chunk;
