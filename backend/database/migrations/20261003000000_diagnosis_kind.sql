-- migrate:up
-- Our own diagnosis notes (symptom -> causes -> urgency -> what to check), next to the Wikipedia
-- articles. Loaded from ai-engine/data/knowledge/diagnosis.md by phronesis/knowledge_notes.py.
alter table knowledge_doc drop constraint knowledge_doc_kind_check;
alter table knowledge_doc add constraint knowledge_doc_kind_check
  check (kind in ('model', 'part', 'manufacturing', 'diagnosis'));
alter table knowledge_chunk drop constraint knowledge_chunk_kind_check;
alter table knowledge_chunk add constraint knowledge_chunk_kind_check
  check (kind in ('model', 'part', 'manufacturing', 'diagnosis'));

-- migrate:down
delete from knowledge_chunk where kind = 'diagnosis';
delete from knowledge_doc where kind = 'diagnosis';
alter table knowledge_chunk drop constraint knowledge_chunk_kind_check;
alter table knowledge_chunk add constraint knowledge_chunk_kind_check
  check (kind in ('model', 'part', 'manufacturing'));
alter table knowledge_doc drop constraint knowledge_doc_kind_check;
alter table knowledge_doc add constraint knowledge_doc_kind_check
  check (kind in ('model', 'part', 'manufacturing'));
