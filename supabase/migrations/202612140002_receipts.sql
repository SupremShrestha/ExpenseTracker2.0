-- The expense UUID also identifies its single receipt. A cleared photo leaves
-- only a sync tombstone. Existing expenses need no changes.
begin;
create table if not exists public.receipts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  photo text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((deleted_at is not null and photo = '') or
         (deleted_at is null and octet_length(photo) <= 600000 and photo like 'data:image/jpeg;base64,/9j/%'))
);
create index if not exists receipts_sync_idx on public.receipts (user_id, updated_at, id);
alter table public.receipts enable row level security;
grant select, insert, update on public.receipts to authenticated;
drop policy if exists "Manage own receipts" on public.receipts;
create policy "Manage own receipts" on public.receipts for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
