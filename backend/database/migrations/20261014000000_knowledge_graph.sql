-- migrate:up
-- His knowledge graph (GraphRAG): the things cars are made of and go wrong with, and how they
-- link, so one question can follow a chain: a symptom -> the faults it can mean -> the parts
-- involved -> the repair -> the garage skill. Built by the engine (ai-engine/phronesis/
-- knowledge/graph): car models, generations and engines from the car tables; parts, symptoms,
-- faults and repairs read out of the knowledge passages by a language model, each link keeping
-- the passage it came from, so he only ever says what a source says.
create table kg_node (
  id bigserial primary key,
  -- make, model, generation, engine, system, part, symptom, fault, repair, skill
  kind text not null,
  name text not null,
  -- The name normalised (lower case, singular), so "Brake pads" and "brake pad" are one node.
  key text not null,
  aliases text[] not null default '{}',
  -- Anything else worth keeping: a part's place on the hologram, a repair's garage skill, a
  -- generation's years.
  props jsonb not null default '{}',
  -- Found by meaning too, with the same model as the passages.
  embedding_model text,
  embedding vector(768),
  unique (kind, key)
);
create index kg_node_embedding_idx on kg_node using hnsw (embedding vector_cosine_ops);
create index kg_node_key_idx on kg_node (key);

create table kg_edge (
  id bigserial primary key,
  src bigint not null references kg_node (id) on delete cascade,
  -- has_model, has_generation, uses_engine, part_of, points_to (symptom -> fault),
  -- affects (fault -> part), leads_to (fault -> fault), fixed_by (fault -> repair),
  -- works_on (repair -> part), needs (repair -> skill)
  rel text not null,
  dst bigint not null references kg_node (id) on delete cascade,
  -- The passage that states it; null for links taken from the car tables.
  chunk_id bigint references knowledge_chunk (id) on delete cascade,
  -- Where it came from: 'car_generation', 'garage', or 'extracted:<model>'.
  source text not null,
  -- The words in the passage that support it.
  quote text
);
create unique index kg_edge_unique_idx on kg_edge (src, rel, dst, coalesce(chunk_id, 0));
create index kg_edge_src_idx on kg_edge (src);
create index kg_edge_dst_idx on kg_edge (dst);

-- Which passages have been read for the graph, and by which model: only new or changed ones
-- are read again (a changed article gets new passages, and these rows go with the old ones).
create table kg_extraction (
  chunk_id bigint primary key references knowledge_chunk (id) on delete cascade,
  model text not null,
  nodes int not null,
  edges int not null,
  extracted_at timestamptz not null default now()
);

-- migrate:down
drop table if exists kg_extraction;
drop table if exists kg_edge;
drop table if exists kg_node;
