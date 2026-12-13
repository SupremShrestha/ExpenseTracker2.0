-- Run after 202612130001_wallets.sql. Subscriptions are reminders only.
begin;
create table if not exists public.subscriptions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  amount_cents bigint not null check (amount_cents between 1 and 99999999999999),
  interval_months smallint not null check (interval_months in (1, 3, 12)),
  first_due date not null,
  wallet_id uuid,
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists subscriptions_sync_idx on public.subscriptions (user_id, updated_at, id);
alter table public.subscriptions enable row level security;
grant select, insert, update on public.subscriptions to authenticated;
drop policy if exists "Manage own subscriptions" on public.subscriptions;
create policy "Manage own subscriptions" on public.subscriptions for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
