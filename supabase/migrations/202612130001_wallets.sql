-- Additive migration for both existing and new Khata projects.
begin;

create table if not exists public.wallets (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  opening_cents bigint not null default 0 check (opening_cents between -99999999999999 and 99999999999999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.transfers (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_wallet_id uuid,
  to_wallet_id uuid,
  amount_cents bigint not null check (amount_cents between 1 and 99999999999999),
  transferred_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (from_wallet_id is distinct from to_wallet_id)
);

-- Null means the built-in Main wallet, including on all existing rows.
alter table public.expenses add column if not exists wallet_id uuid;
alter table public.income add column if not exists wallet_id uuid;
alter table public.recurring add column if not exists wallet_id uuid;

create index if not exists wallets_sync_idx on public.wallets (user_id, updated_at, id);
create index if not exists transfers_sync_idx on public.transfers (user_id, updated_at, id);
alter table public.wallets enable row level security;
alter table public.transfers enable row level security;
grant select, insert, update on public.wallets, public.transfers to authenticated;

drop policy if exists "Manage own wallets" on public.wallets;
create policy "Manage own wallets" on public.wallets for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Manage own transfers" on public.transfers;
create policy "Manage own transfers" on public.transfers for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

commit;
