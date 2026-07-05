-- ============================================================================
-- Northstar — Supabase schema (prototype)
-- Post-diagnosis care-navigation companion
--
-- This is the database layer of the prototype: tables, row-level security,
-- and the retrieval function the orchestration layer calls.
--
-- NOTE: This reflects the SYNTHETIC-DATA prototype. In production, org_id /
-- session_id would be real UUIDs with enforced foreign keys, retrieval would
-- use pgvector semantic search over a vetted knowledge base, and the HIPAA
-- add-on + BAA would be enabled. Those are documented in the case study.
-- Contains NO secrets and NO real patient data.
-- ============================================================================

-- Extensions ----------------------------------------------------------------
create extension if not exists vector;   -- reserved for the pgvector production upgrade

-- Tables --------------------------------------------------------------------
create table if not exists orgs (
  id         text primary key default gen_random_uuid()::text,  -- tenant (hospital)
  name       text not null,
  created_at timestamptz default now()
);

create table if not exists documents (
  id         uuid primary key default gen_random_uuid(),
  source     text not null,        -- e.g. 'NCI', 'MedlinePlus', 'CMS'
  title      text not null,
  content    text not null,
  -- embedding vector(1536),        -- uncomment for the pgvector production upgrade
  metadata   jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create table if not exists sessions (
  id           text primary key default gen_random_uuid()::text,
  org_id       text,               -- tenant tag (text in prototype; uuid+FK in prod)
  external_ref text,               -- opaque, no PHI
  created_at   timestamptz default now()
);

create table if not exists messages (
  id             uuid primary key default gen_random_uuid(),
  session_id     text,
  org_id         text,
  role           text check (role in ('user','assistant')),
  content        text,
  in_scope       boolean,
  emergency_flag boolean default false,
  citations      jsonb default '[]'::jsonb,
  created_at     timestamptz default now()
);

create table if not exists safety_events (   -- escalations / refusals (no PHI)
  id         uuid primary key default gen_random_uuid(),
  session_id text,
  org_id     text,
  event_type text,                 -- e.g. 'emergency_medical', 'emergency_crisis'
  created_at timestamptz default now()
);

create table if not exists audit_log (       -- who / what / when (no PHI)
  id         uuid primary key default gen_random_uuid(),
  org_id     text,
  session_id text,
  action     text,
  created_at timestamptz default now()
);

-- Indexes (every RLS / filter / join column) --------------------------------
create index if not exists idx_messages_session on messages (session_id);
create index if not exists idx_messages_org     on messages (org_id);
create index if not exists idx_sessions_org     on sessions (org_id);
create index if not exists idx_documents_fts
  on documents using gin (to_tsvector('english', title || ' ' || content));

-- Retrieval function --------------------------------------------------------
-- Returns ONE row with a pre-formatted sources block + the ids used.
-- Formatting the sources in SQL keeps the orchestration layer trivial and
-- removes an entire class of array-mapping bugs.
create or replace function match_documents_text(query text)
returns table (sources_text text, source_ids text)
language sql stable as $$
  with hits as (
    select d.id, d.source, d.title, d.content
    from documents d
    where to_tsvector('english', d.title || ' ' || d.content)
          @@ plainto_tsquery('english', query)
    order by ts_rank(
      to_tsvector('english', d.title || ' ' || d.content),
      plainto_tsquery('english', query)
    ) desc
    limit 5
  )
  select
    string_agg('[' || id || '] ' || title || ' (' || source || '): ' || content, E'\n') as sources_text,
    string_agg(id::text, ',') as source_ids
  from hits;
$$;

-- Row-Level Security --------------------------------------------------------
-- The server-side orchestrator uses the secret key and bypasses these; RLS is
-- defense-in-depth and the B2B2C tenant boundary. In production, tenant
-- isolation is keyed on an org_id JWT claim (commented example below).
alter table orgs          enable row level security;
alter table documents     enable row level security;
alter table sessions      enable row level security;
alter table messages      enable row level security;
alter table safety_events enable row level security;
alter table audit_log     enable row level security;

create policy "documents are public read"
  on documents for select using (true);

-- Production tenant isolation (requires an authenticated JWT carrying org_id):
-- create policy "tenant isolation" on messages for select
--   using (org_id = (auth.jwt() ->> 'org_id')::text);

-- Illustrative seed data (synthetic, general, non-PHI) ----------------------
insert into documents (source, title, content) values
('NCI','Questions after a cancer diagnosis','Useful questions for your care team: What type and stage is it? What are my options at a high level? What is the goal of each option? Who coordinates my care? What support services exist? It is okay to ask for time to decide.'),
('NCI','Your cancer care team','A cancer care team often includes a medical oncologist, a surgeon, a radiation oncologist, oncology nurses, a social worker, and a patient navigator who helps coordinate appointments.'),
('MedlinePlus','Type 2 diabetes basics','Type 2 diabetes is a condition where the body does not use insulin well, leading to higher blood sugar over time. It is common and manageable with a care team through lifestyle, monitoring, and sometimes medication.'),
('MedlinePlus','Preparing for a specialist visit','To prepare: write your main questions, bring a list of current medicines, note symptoms and dates, bring records or test results, and consider bringing someone to take notes.'),
('CMS','Understanding costs','A deductible is what you pay before the plan starts paying; a copay is a fixed amount per service; coinsurance is a percentage you share. Asking for a cost estimate before a procedure is reasonable.')
on conflict do nothing;
