-- One effective monthly rule per owner. A zero limit stops the previous rule.
begin;
create table if not exists public.monthly_budgets (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and left(id, 4) <> '0000'),
  limit_cents bigint not null check (limit_cents between 0 and 99999999999999),
  rollover boolean not null default false,
  reduce_percent integer not null default 0 check (reduce_percent between 0 and 100),
  free_days integer not null default 0 check (free_days between 0 and 31),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id),
  check (limit_cents > 0 or (not rollover and reduce_percent = 0 and free_days = 0))
);
create index if not exists monthly_budgets_sync_idx on public.monthly_budgets (user_id, updated_at, id);
alter table public.monthly_budgets enable row level security;
grant select, insert, update on public.monthly_budgets to authenticated;
drop policy if exists "Manage own budgets" on public.monthly_budgets;
create policy "Manage own budgets" on public.monthly_budgets for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
