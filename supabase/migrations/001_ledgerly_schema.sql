-- =============================================================================
-- LEDGERLY — Authoritative Supabase PostgreSQL Schema (17 Tables + Strict RLS)
-- Single Source of Truth for all financial data.
-- Google Sheets & Google Drive are async external mirrors via transactional outbox.
-- =============================================================================

create extension if not exists pgcrypto;

-- Non-exposed private schema for RLS helpers, outbox triggers, and encrypted OAuth tokens
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 1. PROFILES
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  avatar_url text,
  default_currency text not null default 'INR',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-create profile on signup
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, ''), '@', 1)),
    coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- -----------------------------------------------------------------------------
-- 2. WORKSPACES & 3. WORKSPACE MEMBERS
-- -----------------------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  industry text not null default 'construction'
    check (industry in ('construction', 'freelancer', 'events', 'small_business', 'consulting', 'property', 'personal')),
  currency text not null default 'INR',
  created_by uuid not null references auth.users(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

-- Covering index for index-only RLS checks
create unique index if not exists workspace_members_ws_user_role_idx
  on public.workspace_members (workspace_id, user_id) include (role);

-- Recursion-safe RLS helper
create or replace function private.has_workspace_role(
  p_workspace_id uuid,
  p_roles text[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = (select auth.uid())
      and (p_roles is null or wm.role = any(p_roles))
  );
$$;

revoke execute on function private.has_workspace_role(uuid, text[]) from public, anon;
grant execute on function private.has_workspace_role(uuid, text[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. CONTACTS (Clients, Suppliers, Contractors, Workers, Other)
-- -----------------------------------------------------------------------------
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 140),
  contact_type text not null check (contact_type in ('client', 'supplier', 'contractor', 'worker', 'other')),
  phone text,
  email text,
  gst_or_tax_id text,
  notes text,
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contacts_workspace_idx on public.contacts (workspace_id) where archived_at is null;

-- -----------------------------------------------------------------------------
-- 5. PROJECTS
-- -----------------------------------------------------------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  template text not null default 'construction',
  client_contact_id uuid references public.contacts(id) on delete set null,
  budget_paise bigint not null default 0 check (budget_paise >= 0),
  status text not null default 'active' check (status in ('active', 'on_hold', 'completed', 'archived')),
  start_date date,
  end_date date,
  location text,
  notes text,
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_workspace_idx on public.projects (workspace_id, status);

-- -----------------------------------------------------------------------------
-- 6. CATEGORIES (User-customizable; never hardcoded in financial math)
-- -----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  kind text not null check (kind in ('income', 'expense', 'both')),
  color text not null default '#1B4D3E',
  icon text not null default 'tag',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, name, kind)
);
create index if not exists categories_workspace_idx on public.categories (workspace_id) where archived_at is null;

-- -----------------------------------------------------------------------------
-- 7. ACCOUNTS (Cash, Bank, UPI, Petty Cash, Credit)
-- -----------------------------------------------------------------------------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  account_type text not null check (account_type in ('bank', 'cash', 'upi', 'petty_cash', 'credit', 'other')),
  opening_balance_paise bigint not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists accounts_workspace_idx on public.accounts (workspace_id) where archived_at is null;

-- -----------------------------------------------------------------------------
-- 8. PAYMENT OBLIGATIONS (Expected Incoming / Outgoing, Advances, Partial Payments)
-- -----------------------------------------------------------------------------
create table if not exists public.payment_obligations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  direction text not null check (direction in ('receivable', 'payable')),
  title text not null check (length(trim(title)) between 1 and 180),
  expected_amount_paise bigint not null check (expected_amount_paise > 0),
  paid_amount_paise bigint not null default 0 check (paid_amount_paise >= 0),
  due_date date,
  status text not null default 'pending' check (status in ('pending', 'partial', 'settled', 'cancelled')),
  is_advance boolean not null default false,
  notes text,
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists obligations_workspace_idx on public.payment_obligations (workspace_id, direction, status);

-- -----------------------------------------------------------------------------
-- 9. TRANSACTIONS (Authoritative completed cash movements; integer minor units)
-- -----------------------------------------------------------------------------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  type text not null check (type in ('income', 'expense', 'transfer')),
  amount_paise bigint not null check (amount_paise > 0),
  is_refund boolean not null default false,
  reversed_transaction_id uuid references public.transactions(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  transfer_to_account_id uuid references public.accounts(id) on delete set null,
  obligation_id uuid references public.payment_obligations(id) on delete set null,
  transaction_date date not null default current_date,
  description text not null default '',
  payment_method text not null default 'upi'
    check (payment_method in ('upi', 'cash', 'bank_transfer', 'cheque', 'card', 'other')),
  reference_number text,
  notes text,
  created_by uuid references auth.users(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists transactions_workspace_date_idx on public.transactions (workspace_id, transaction_date desc) where archived_at is null;
create index if not exists transactions_project_idx on public.transactions (project_id) where project_id is not null and archived_at is null;

-- -----------------------------------------------------------------------------
-- 10. BUDGETS (Project-level, Category-level, Monthly)
-- -----------------------------------------------------------------------------
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  scope text not null check (scope in ('project', 'category', 'monthly')),
  project_id uuid references public.projects(id) on delete cascade,
  category_id uuid references public.categories(id) on delete cascade,
  month_key text, -- YYYY-MM for monthly budgets
  limit_paise bigint not null check (limit_paise > 0),
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists budgets_workspace_idx on public.budgets (workspace_id) where archived_at is null;

-- -----------------------------------------------------------------------------
-- 11. TRANSACTION ATTACHMENTS & 12. TRANSACTION TAGS
-- -----------------------------------------------------------------------------
create table if not exists public.transaction_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists attachments_tx_idx on public.transaction_attachments (transaction_id);

create table if not exists public.transaction_tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  tag text not null check (length(trim(tag)) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (transaction_id, tag)
);
create index if not exists tags_tx_idx on public.transaction_tags (transaction_id);

-- -----------------------------------------------------------------------------
-- 13. GOOGLE INTEGRATIONS (Public metadata only; tokens live in private schema)
-- -----------------------------------------------------------------------------
create table if not exists public.google_integrations (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  status text not null default 'disconnected' check (status in ('connected', 'disconnected', 'error')),
  sync_enabled boolean not null default true,
  google_email text,
  drive_folder_id text,
  drive_folder_name text,
  workspace_spreadsheet_id text,
  backup_schedule text not null default 'weekly' check (backup_schedule in ('manual', 'daily', 'weekly', 'monthly')),
  retention_count int not null default 12 check (retention_count between 1 and 100),
  last_synced_at timestamptz,
  last_backup_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

-- Encrypted OAuth tokens isolated in non-exposed private schema (NEVER readable from browser)
create table if not exists private.google_oauth_tokens (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  encrypted_refresh_token text not null,
  access_token text,
  access_token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 14. SYNC JOBS (Durable Outbox Queue) & 15. SYNC MAPPINGS
-- -----------------------------------------------------------------------------
create table if not exists public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid,
  entity_type text not null,
  entity_id uuid not null,
  operation text not null check (operation in ('INSERT', 'UPDATE', 'ARCHIVE')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed', 'dead')),
  attempts int not null default 0,
  next_run_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sync_jobs_pending_dedup_idx
  on public.sync_jobs (workspace_id, entity_type, entity_id)
  where status = 'pending';

create index if not exists sync_jobs_poll_idx
  on public.sync_jobs (workspace_id, status, next_run_at);

create table if not exists public.sync_mappings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid,
  entity_type text not null,
  record_id uuid not null,
  google_spreadsheet_id text not null,
  sheet_name text not null,
  sheet_row_index int not null,
  sync_status text not null default 'synced' check (sync_status in ('synced', 'pending', 'error')),
  last_synced_at timestamptz not null default now(),
  unique (workspace_id, entity_type, record_id, google_spreadsheet_id, sheet_name)
);
create index if not exists sync_mappings_lookup_idx on public.sync_mappings (workspace_id, entity_type, record_id);

-- -----------------------------------------------------------------------------
-- 16. BACKUP JOBS & 17. BACKUP HISTORY
-- -----------------------------------------------------------------------------
create table if not exists public.backup_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  scope text not null default 'workspace' check (scope in ('workspace', 'project')),
  trigger_type text not null default 'manual' check (trigger_type in ('manual', 'daily', 'weekly', 'monthly')),
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  error_message text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.backup_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  scope text not null check (scope in ('workspace', 'project')),
  file_name text not null,
  drive_file_id text,
  drive_web_url text,
  record_count int not null default 0,
  checksum_sha256 text,
  verified boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists backup_history_workspace_idx on public.backup_history (workspace_id, created_at desc);

-- =============================================================================
-- STRICT WORKSPACE-SCOPED RLS POLICIES (ALL 17 TABLES)
-- =============================================================================

alter table public.profiles enable row level security;
create policy "profiles_select_own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

alter table public.workspaces enable row level security;
create policy "workspaces_select" on public.workspaces for select to authenticated
  using ((select private.has_workspace_role(id, null)) or created_by = (select auth.uid()));
create policy "workspaces_insert" on public.workspaces for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "workspaces_update" on public.workspaces for update to authenticated
  using ((select private.has_workspace_role(id, array['owner', 'admin'])))
  with check ((select private.has_workspace_role(id, array['owner', 'admin'])));

alter table public.workspace_members enable row level security;
create policy "members_select" on public.workspace_members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_workspace_role(workspace_id, null)));
create policy "members_insert" on public.workspace_members for insert to authenticated
  with check ((select private.has_workspace_role(workspace_id, array['owner', 'admin'])));
create policy "members_update" on public.workspace_members for update to authenticated
  using ((select private.has_workspace_role(workspace_id, array['owner', 'admin'])))
  with check ((select private.has_workspace_role(workspace_id, array['owner', 'admin'])));
create policy "members_delete" on public.workspace_members for delete to authenticated
  using ((select private.has_workspace_role(workspace_id, array['owner', 'admin'])));

-- Apply uniform workspace-role RLS to all financial domain tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'contacts', 'projects', 'categories', 'accounts',
    'payment_obligations', 'transactions', 'budgets',
    'transaction_attachments', 'transaction_tags'
  ] loop
    execute format('alter table public.%I enable row level security;', t);
    execute format(
      'create policy "%s_select" on public.%I for select to authenticated
         using ((select private.has_workspace_role(workspace_id, null)));', t, t);
    execute format(
      'create policy "%s_insert" on public.%I for insert to authenticated
         with check ((select private.has_workspace_role(workspace_id, array[''owner'',''admin'',''member''])));', t, t);
    execute format(
      'create policy "%s_update" on public.%I for update to authenticated
         using ((select private.has_workspace_role(workspace_id, array[''owner'',''admin'',''member''])))
         with check ((select private.has_workspace_role(workspace_id, array[''owner'',''admin'',''member''])));', t, t);
    execute format(
      'create policy "%s_delete" on public.%I for delete to authenticated
         using ((select private.has_workspace_role(workspace_id, array[''owner'',''admin''])));', t, t);
  end loop;
end $$;

alter table public.google_integrations enable row level security;
create policy "gi_select" on public.google_integrations for select to authenticated
  using ((select private.has_workspace_role(workspace_id, null)));

alter table public.sync_jobs enable row level security;
create policy "sync_jobs_select" on public.sync_jobs for select to authenticated
  using ((select private.has_workspace_role(workspace_id, null)));

alter table public.sync_mappings enable row level security;
create policy "sync_mappings_select" on public.sync_mappings for select to authenticated
  using ((select private.has_workspace_role(workspace_id, null)));

alter table public.backup_jobs enable row level security;
create policy "backup_jobs_select" on public.backup_jobs for select to authenticated
  using ((select private.has_workspace_role(workspace_id, null)));
create policy "backup_jobs_insert" on public.backup_jobs for insert to authenticated
  with check ((select private.has_workspace_role(workspace_id, array['owner', 'admin', 'member'])));

alter table public.backup_history enable row level security;
create policy "backup_history_select" on public.backup_history for select to authenticated
  using ((select private.has_workspace_role(workspace_id, null)));

-- =============================================================================
-- DURABLE TRANSACTIONAL OUTBOX TRIGGER (SUPABASE -> GOOGLE SHEETS)
-- Never blocks or fails a confirmed financial transaction!
-- =============================================================================
create or replace function private.enqueue_google_sync_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_entity_id uuid;
  v_project_id uuid;
  v_operation text;
  v_payload jsonb;
begin
  if TG_OP = 'DELETE' then
    v_workspace_id := old.workspace_id;
    v_entity_id := old.id;
    v_operation := 'ARCHIVE';
    v_payload := to_jsonb(old);
  else
    v_workspace_id := new.workspace_id;
    v_entity_id := new.id;
    v_payload := to_jsonb(new);
    if (v_payload->>'archived_at') is not null then
      v_operation := 'ARCHIVE';
    elsif TG_OP = 'INSERT' then
      v_operation := 'INSERT';
    else
      v_operation := 'UPDATE';
    end if;
  end if;

  v_project_id := nullif(v_payload->>'project_id', '')::uuid;

  -- Fast-exit if Google sync is not connected/enabled for this workspace
  if not exists (
    select 1 from public.google_integrations gi
    where gi.workspace_id = v_workspace_id
      and gi.status = 'connected'
      and gi.sync_enabled = true
  ) then
    return null;
  end if;

  begin
    insert into public.sync_jobs (workspace_id, project_id, entity_type, entity_id, operation, payload)
    values (v_workspace_id, v_project_id, TG_TABLE_NAME, v_entity_id, v_operation, v_payload)
    on conflict (workspace_id, entity_type, entity_id) where (status = 'pending')
    do update set
      operation = excluded.operation,
      payload = excluded.payload,
      next_run_at = now(),
      updated_at = now();
  exception when others then
    raise warning 'enqueue_google_sync_job ignored error for %.%: %', TG_TABLE_NAME, v_entity_id, sqlerrm;
  end;

  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'transactions', 'projects', 'contacts',
    'categories', 'payment_obligations', 'budgets'
  ] loop
    execute format('drop trigger if exists trg_%I_google_sync on public.%I;', t, t);
    execute format(
      'create trigger trg_%I_google_sync
         after insert or update or delete on public.%I
         for each row execute function private.enqueue_google_sync_job();', t, t
    );
  end loop;
end $$;

-- Atomic worker job claimer with FOR UPDATE SKIP LOCKED
create or replace function private.claim_sync_jobs(p_limit int default 25)
returns setof public.sync_jobs
language sql
security definer
set search_path = ''
as $$
  with cte as (
    select id
    from public.sync_jobs
    where status in ('pending', 'failed')
      and next_run_at <= now()
      and attempts < 6
    order by created_at asc
    limit p_limit
    for update skip locked
  )
  update public.sync_jobs j
  set status = 'processing', attempts = j.attempts + 1, updated_at = now()
  from cte
  where j.id = cte.id
  returning j.*;
$$;

revoke execute on function private.claim_sync_jobs(int) from public, anon, authenticated;
grant execute on function private.claim_sync_jobs(int) to service_role;

-- Atomic workspace creation RPC (creates workspace + owner role + default accounts + industry categories)
create or replace function public.create_workspace_with_template(
  p_name text,
  p_industry text default 'construction',
  p_currency text default 'INR'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.workspaces (name, industry, currency, created_by)
  values (trim(p_name), p_industry, p_currency, v_uid)
  returning id into v_ws_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_ws_id, v_uid, 'owner');

  insert into public.accounts (workspace_id, name, account_type) values
    (v_ws_id, 'Primary Bank', 'bank'),
    (v_ws_id, 'UPI / Digital', 'upi'),
    (v_ws_id, 'Site Petty Cash', 'cash');

  if p_industry = 'construction' then
    insert into public.categories (workspace_id, name, kind, color) values
      (v_ws_id, 'Client Payment', 'income', '#15803D'),
      (v_ws_id, 'Client Advance', 'income', '#0D9488'),
      (v_ws_id, 'Labour Wages', 'expense', '#1B4D3E'),
      (v_ws_id, 'Materials', 'expense', '#B45309'),
      (v_ws_id, 'Transportation', 'expense', '#4A7C6B'),
      (v_ws_id, 'Equipment Rental', 'expense', '#6D28D9'),
      (v_ws_id, 'Subcontractors', 'expense', '#BE123C'),
      (v_ws_id, 'Miscellaneous', 'expense', '#475569');
  elsif p_industry = 'freelancer' then
    insert into public.categories (workspace_id, name, kind, color) values
      (v_ws_id, 'Client Retainer', 'income', '#15803D'),
      (v_ws_id, 'Project Milestone', 'income', '#0D9488'),
      (v_ws_id, 'Software & SaaS', 'expense', '#1B4D3E'),
      (v_ws_id, 'Hardware', 'expense', '#B45309'),
      (v_ws_id, 'Travel', 'expense', '#4A7C6B'),
      (v_ws_id, 'Marketing', 'expense', '#6D28D9');
  else
    insert into public.categories (workspace_id, name, kind, color) values
      (v_ws_id, 'Sales / Revenue', 'income', '#15803D'),
      (v_ws_id, 'Client Advance', 'income', '#0D9488'),
      (v_ws_id, 'Operations', 'expense', '#1B4D3E'),
      (v_ws_id, 'Vendors & Supplies', 'expense', '#B45309'),
      (v_ws_id, 'Staff & Payroll', 'expense', '#4A7C6B'),
      (v_ws_id, 'Utilities & Rent', 'expense', '#475569');
  end if;

  return v_ws_id;
end;
$$;

revoke execute on function public.create_workspace_with_template(text, text, text) from public, anon;
grant execute on function public.create_workspace_with_template(text, text, text) to authenticated;
