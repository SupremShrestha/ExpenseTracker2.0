-- Versions are independent of live rows so they can arrive in any sync order.
-- Each change has a fresh ID. The transaction ID is scoped by kind.
begin;
create table if not exists public.transaction_history (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  transaction_id uuid not null,
  kind text not null check (kind in ('expense', 'income')),
  action text not null check (action in ('edit','delete','restore','revert','category','import','purchase')),
  previous text not null check (jsonb_typeof(previous::jsonb) = 'object'),
  next text not null check (jsonb_typeof(next::jsonb) = 'object'),
  receipt_change text check (receipt_change in ('added','removed','replaced')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists transaction_history_sync_idx on public.transaction_history (user_id, updated_at, id);
alter table public.transaction_history enable row level security;
grant select, insert, update on public.transaction_history to authenticated;
drop policy if exists "Manage own transaction history" on public.transaction_history;
create policy "Manage own transaction history" on public.transaction_history for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
