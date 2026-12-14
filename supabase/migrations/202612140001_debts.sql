-- Loans, shared bills and individual repayments. No changes to existing entries.
begin;
create table if not exists public.debts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('lent','borrowed','split','settlement')),
  parent_id uuid,
  person text not null check (length(person) <= 80),
  amount_cents bigint not null check (amount_cents between 1 and 99999999999999),
  recorded_on date not null,
  due_on date check (due_on >= recorded_on),
  note text not null default '' check (length(note) <= 300),
  wallet_id uuid,
  category_id uuid,
  shares text not null default '[]' check (jsonb_typeof(shares::jsonb) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((kind = 'settlement') = (parent_id is not null)),
  check (kind = 'split' or length(trim(person)) > 0)
);
create index if not exists debts_sync_idx on public.debts (user_id, updated_at, id);
alter table public.debts enable row level security;
grant select, insert, update on public.debts to authenticated;
drop policy if exists "Manage own debts" on public.debts;
create policy "Manage own debts" on public.debts for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
