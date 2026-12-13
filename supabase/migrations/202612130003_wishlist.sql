-- An active expense with the same UUID is the purchase record.
begin;
create table if not exists public.wishlist (
    id uuid primary key,
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    name text not null check (length(trim(name)) between 1 and 100),
    price_cents bigint not null check (price_cents between 1 and 99999999999999),
    saved_cents bigint not null default 0 check (saved_cents between 0 and 99999999999999),
    priority text not null check (priority in ('Essential', 'Want', 'Luxury')),
    target_on date,
    wallet_id uuid,
    note text not null default '' check (length(note) <= 1000),
    link text not null default '' check (length(link) <= 2048),
    photo text not null default '' check (length(photo) <= 65000),
    price_log text not null default '[]' check (length(price_log) <= 10000),
    position integer not null default 0,
    cooling boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    deleted_at timestamptz
);
create index if not exists wishlist_sync_idx on public.wishlist (user_id, updated_at, id);
alter table public.wishlist enable row level security;
grant select, insert, update on public.wishlist to authenticated;
drop policy if exists "Manage own wishlist" on public.wishlist;
create policy "Manage own wishlist" on public.wishlist for all to authenticated
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
commit;
