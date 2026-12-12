-- Run in Supabase SQL Editor. Each authenticated user owns exactly one snapshot.
create table if not exists public.oblik_snapshots (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision bigint not null default 1 check (revision > 0),
 payload jsonb not null check (jsonb_typeof(payload) = 'object'),
 updated_at timestamptz not null default now()
);
alter table public.oblik_snapshots enable row level security;
revoke all on public.oblik_snapshots from anon;
grant select, insert, update on public.oblik_snapshots to authenticated;
drop policy if exists own_read on public.oblik_snapshots;
create policy own_read on public.oblik_snapshots for select to authenticated using (auth.uid() = user_id);
drop policy if exists own_insert on public.oblik_snapshots;
create policy own_insert on public.oblik_snapshots for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists own_update on public.oblik_snapshots;
create policy own_update on public.oblik_snapshots for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
