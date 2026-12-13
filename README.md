# Khata · Expense Tracker

An offline-first personal finance app for recording expenses and income, tracking budgets and savings goals, and reviewing spending over time. The app stores data in the browser first, then synchronizes it to the signed-in user's Supabase account when a connection is available. It can also be installed as a Progressive Web App (PWA) on supported devices.

## Features

- **Expenses:** Record an amount, date, note, and category. Add, edit, or delete entries from Home or Activity.
- **Income and savings:** Log income by date and source. Home summarizes monthly income, spending, saved amount, and savings rate.
- **Categories and budgets:** Create and color categories, set monthly limits, and review budget progress.
- **Activity:** Browse a month or all months; search notes and filter by category and amount range.
- **Insights:** View spending by category and day, monthly budget progress, and yearly totals and trends.
- **Recurring items:** Schedule monthly expense or income entries. When a due date has passed, the app creates any missing entries after a successful sync. A day later than the month's final day is clamped to that final day. Editing a rule affects future entries; deleting a rule stops future entries.
- **Savings goals:** Set a target, optional deadline, and current saved amount; add or withdraw saved money.
- **Offline access:** Existing local data remains available without a network connection. Changes are queued locally and synchronized when the app is online again.
- **Account sync:** Email/password sign-in, Google sign-in, and password reset are provided by Supabase Auth. Row-level security keeps each account's cloud records separate.
- **Backup and restore:** Download or restore a full JSON backup, or export/import expenses as CSV.
- **Appearance and installability:** System, light, and dark themes; installable PWA with cached app assets and automatic updates.

Amounts use the browser's locale for number formatting. The app does not currently have a currency setting.

## Technology

- React 19 and TypeScript
- Vite 8
- Dexie and IndexedDB for local persistence and live UI updates
- Supabase Auth and Postgres for accounts and cross-device synchronization
- Recharts for spending charts
- `vite-plugin-pwa` and Workbox for the installable app and offline app shell
- Oxlint for linting

## Requirements

- Node.js and npm versions supported by the Vite version in `package.json`
- A Supabase project for sign-in and cloud synchronization

## Run locally

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` in the project root with your Supabase project URL and **publishable/anon** key:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
   ```

   Vite exposes variables prefixed with `VITE_` in the browser bundle. Use only the Supabase publishable (formerly anon) key here. **Never put a Supabase service-role key in this file or in client code.** `.env.local` is excluded by `.gitignore`.

3. Configure the Supabase database and authentication as described below.

4. Start the development server:

   ```sh
   npm run dev
   ```

   Open the local URL printed by Vite (usually `http://localhost:5173`). Restart the server after changing environment variables.

## Supabase setup

The app expects five tables in the `public` schema: `categories`, `expenses`, `recurring`, `income`, and `goals`. Each row belongs to one authenticated user through `user_id`. The app sends inserts without `user_id`, so the column must default to `auth.uid()`. Enable row-level security (RLS) and apply an owner policy to every table.

For a new Supabase project, open **SQL Editor** and run the following schema and policies. If you already created tables, check that they contain the same columns and types before applying policies; `CREATE TABLE IF NOT EXISTS` does not alter an existing table.

```sql
create table if not exists public.categories (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  color text,
  budget numeric(14, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.expenses (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid,
  amount numeric(14, 2) not null,
  note text not null default '',
  spent_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.recurring (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'expense' check (kind in ('expense', 'income')),
  category_id uuid,
  amount numeric(14, 2) not null,
  note text not null default '',
  day_of_month smallint not null check (day_of_month between 1 and 31),
  starts_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.income (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  amount numeric(14, 2) not null,
  note text not null default '',
  received_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.goals (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  target numeric(14, 2) not null,
  saved numeric(14, 2) not null default 0,
  deadline date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.categories enable row level security;
alter table public.expenses enable row level security;
alter table public.recurring enable row level security;
alter table public.income enable row level security;
alter table public.goals enable row level security;

grant select, insert, update, delete on table
  public.categories, public.expenses, public.recurring, public.income, public.goals
to authenticated;

drop policy if exists "Users can access own categories" on public.categories;
create policy "Users can access own categories" on public.categories
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can access own expenses" on public.expenses;
create policy "Users can access own expenses" on public.expenses
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can access own recurring" on public.recurring;
create policy "Users can access own recurring" on public.recurring
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can access own income" on public.income;
create policy "Users can access own income" on public.income
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can access own goals" on public.goals;
create policy "Users can access own goals" on public.goals
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
```

The client uses UUID IDs and `updated_at` timestamps to synchronize rows. Deletes are soft deletes: the app sets `deleted_at` and syncs that timestamp, so records are retained in Postgres. Category references are intentionally not foreign keys; removing a category makes its existing expenses and recurring rules uncategorized.

### Authentication settings

In the Supabase dashboard:

1. Under **Authentication → URL Configuration**, set the site URL for your deployment and add each development/deployment origin to the redirect URL allow list. For local development, add `http://localhost:5173`. The app sends the current origin as the OAuth and password-reset redirect target.
2. Enable **Email** sign-in. The current sign-up screen expects an immediate session; if email confirmations are enabled, confirm the account before signing in (or disable confirmations for the project).
3. To use **Continue with Google**, enable Google under **Authentication → Sign-in providers**, configure its OAuth credentials, and add Supabase's callback URL to the Google OAuth client.

## Using the app

After signing in, use the bottom navigation:

- **Home:** Change the displayed month, see total expenses grouped by category, review recent expenses, and add income. Select **Add expense** to record spending, or **View income** to edit a payment. Use the arrows on Daily spending to browse seven-day periods within the month. Select a bar to see a single day’s amount and select it again to return to the seven-day total.
- **Activity:** Search and filter expenses for the selected month, or switch to all months. The list shows up to 200 matching rows at a time. Select an expense to edit or delete it.
- **Insights:** Review category and daily charts, budget progress, and yearly summaries. Set budgets under **Settings → Categories**.
- **Plan:** Create and update savings goals and monthly recurring expense or income rules.
- **Settings:** Change the theme, manage categories and their budgets, back up or restore data, and sign out.

The sync indicator in the top bar shows **Synced**, **Syncing**, **Offline**, or **Sync error**. Opening the app, reconnecting, or selecting the indicator checks the full account history for late uploads from offline devices. Routine background checks only fetch recent changes. Local edits are also synchronized automatically when the app is online, when connectivity returns, when the page becomes visible, and periodically while the app is open.

## Backup and import formats

Use **Settings → Backup & restore** before clearing browser data or moving to another account/device.

### Full JSON backup

The recommended backup contains active expenses, income, categories (including budgets and colors), recurring rules, and savings goals. It excludes deleted rows and local sync metadata. Restore merges items by ID: newer local versions are kept, newer backup versions are restored, and restored rows are marked for sync. Restore does not erase other local items absent from the backup.

### Expense CSV

CSV is for expenses only; it does not include income, goals, budgets, or recurring rules. The exported header is:

```csv
date,amount,category,note
```

Dates use `YYYY-MM-DD`. Import requires `date` and `amount`; `category` and `note` are optional. Amounts use a decimal point. Quote amounts containing thousands separators, such as `"1,250.50"`. Rows with invalid dates or amounts are skipped. Unknown category names are created during import. Re-importing identical entries skips duplicates.

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server. |
| `npm run build` | Type-check the app and create the production build in `dist/`. |
| `npm run preview` | Serve the production build locally for a preview. |
| `npm test` | Run local regression tests with Node.js 22.6+ (no Supabase account required). |
| `npm run lint` | Run Oxlint. |

The PWA service worker is generated as part of the production build. Deploy the contents of `dist/` to a static host configured to serve `index.html` for app routes. Use HTTPS in production so browsers can install the PWA and run its service worker.

The sign-in screen loads first. Account data and navigation load once the app identifies the account. Charts, Plan, and Settings load on demand. The service worker precaches these files for offline use, so the first installation still downloads the full app.

## Project structure

```text
src/
  App.tsx              Authentication gate
  Account.tsx          Account storage and sync lifecycle
  Shell.tsx            Main navigation, sync status, and expense dialog
  Home.tsx             Monthly summary and recent expenses
  Activity.tsx         Expense history, search, and filters
  expenses.ts          Indexed expense reads, filtering, and totals
  Insights.tsx         Budget, charts, and yearly view
  Plan.tsx             Recurring rules and savings goals
  Settings.tsx         Theme, categories, backup, and account settings
  db.ts                IndexedDB schema and data operations
  useData.ts           Reactive local data hooks
  sync.ts              Supabase push/pull synchronization
  recurringLogic.ts    Monthly recurring entry generation
  DataTools.tsx        JSON backup and CSV import/export
  supabase.ts          Supabase client configuration
  useAuth.ts           Session and offline account handling
vite.config.ts         Vite and PWA configuration
```

## Troubleshooting

- **The app does not start or Supabase reports a missing URL/key:** Check that `.env.local` is in the repository root, both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set, and restart Vite.
- **The sync indicator shows an error:** Check the displayed error, confirm the five tables and column names match the SQL above, and make sure RLS is enabled with the owner policies and authenticated grants.
- **Sign-up says email confirmation is enabled:** Confirm the new account from its email, or change the Supabase Email provider setting to disable confirmations.
- **Google sign-in or password reset returns to an error page:** Check the Supabase redirect allow list and provider callback configuration.
- **Changes stay offline:** Local changes remain on the current browser profile until it can reach Supabase. Reconnect and reopen the app or select the sync indicator. Back up data before clearing site storage; IndexedDB is stored by the browser per site.
- **A different account is used on the same browser:** Each account has separate local storage. Signing out or switching accounts keeps unsynced edits on this device. Sign back in to the original account to sync them. An existing installation keeps its original database for the recorded owner.
