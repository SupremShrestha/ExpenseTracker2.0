# Khata · Expense Tracker

An offline-first personal finance app for recording expenses and income, tracking budgets and savings goals, and reviewing spending over time. Khata saves records locally and syncs them to the signed-in user's Supabase account when online. Use the web app, install it as a Progressive Web App (PWA), or build the [Android APK with home screen widgets](#android-app-and-widgets).

## Features

- **Expenses:** Record an amount, date, note, and category. Add, edit, or delete entries from Home or Activity.
- **Receipts** attach a photo to an expense, scan printed text on the device and review suggested fields before saving.
- **Income and savings:** Log income by date and source. Home summarizes monthly income, spending, saved amount, and savings rate.
- **Categories and budgets** support limits by category and a separate monthly limit across all wallets. Track your daily allowance, month-end forecast and spending challenges.
- **Transaction recovery** lets you compare edits, restore previous versions and recover deleted expenses and income from the recycle bin.
- **Activity** combines spending and income in a dated history. Search notes, income sources and categories, or filter by type, month, wallet and amount.
- **Wallets** track balances for cash, bank accounts and other payment methods. Record transfers without changing income, spending or savings rates.
- **Debts and shared bills** track borrowing, lending, personal shares, due dates and partial or full repayments.
- **Wishlist** tracks purchase targets, photos, links, prices and savings. Preview wallet balances and upcoming commitments before recording a purchase.
- **Subscriptions** track monthly, quarterly and yearly renewals, annual costs and average monthly costs. Export upcoming renewals to a calendar app.
- **Notifications** show overall and category budget milestones and upcoming payments in Khata, with optional device alerts.
- **Nepal preferences** include rupee formatting, Bikram Sambat dates and Nepali numeral entry.
- **Forecast** projects wallet balances, shows upcoming shortfalls and estimates daily spending money over 7, 30 or 90 days.
- **Insights** compares spending across months, tracks budgets, shows a financial calendar and exports PDF and Excel statements.
- **Recurring items:** Schedule monthly expense or income entries. When a due date has passed, the app creates any missing entries after a successful sync. A day later than the month's final day is clamped to that final day. Editing a rule affects future entries; deleting a rule stops future entries.
- **Savings goals:** Set a target, optional deadline, and current saved amount; add or withdraw saved money.
- **Privacy and app lock** hide amounts and protect each account on this browser with a PIN and optional device verification.
- **Offline access:** Existing local data remains available without a network connection. Changes are queued locally and synchronized when the app is online again.
- **Account sync:** Email/password sign-in, Google sign-in, and password reset are provided by Supabase Auth. Row-level security keeps each account's cloud records separate.
- **Backup and restore:** Download or restore a full JSON backup, or export/import expenses as CSV.
- **Appearance and installability:** System, light, and dark themes; installable PWA with cached app assets and automatic updates.

Transaction calculations use integer cents. The original expense and income tables keep decimal amounts for compatibility with existing clients and backups. The browser locale controls number formatting by default. Settings includes an optional NPR display for this device.

## Roadmap

| Phase | Focus | Status |
| --- | --- | --- |
| 1 | Feature folders, shared components and automated tests | Implemented |
| 2 | Unified transactions, integer-cent calculations and migrations | Implemented |
| 3 | Wallets, balances and transfers | Implemented alongside Phase 2 |
| 4 | Mobile keypad, gestures, quick entry and undo | Implemented |
| 5 | Smarter insights, financial calendar and downloadable reports | Implemented |
| 6 | Notifications, subscriptions and Nepal-specific features | Implemented |
| 7 | Wishlist, savings allocations and purchase planning | Implemented |
| 8 | Borrowing, lending, shared bills and settlements | Implemented |
| 9 | Cash flow forecasts, wallet projections and daily spending estimates | Implemented |
| 10 | Receipt photos, on-device OCR and receipt search | Implemented |
| 11 | PIN lock, device verification and privacy mode | Implemented |
| 12 | Transaction history, version restore and recycle bin | Implemented |
| 13 | Monthly budgets, rollover, daily allowances, spending challenges and budget history | Implemented |

## Technology

- [Capacitor 8 for Android](https://capacitorjs.com/docs/v8/android) and native [Android widgets](https://developer.android.com/develop/ui/views/appwidgets)
- React 19 and TypeScript
- Vite 8
- Dexie and IndexedDB for local persistence and live UI updates
- Supabase Auth and Postgres for accounts and cross-device synchronization
- Recharts for spending charts
- `vite-plugin-pwa` and Workbox for the installable app and offline app shell
- Oxlint for linting

## Requirements

- Node.js 22.12+ and npm. CI runs on Node.js 22.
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

The base schema includes `categories`, `expenses`, `recurring`, `income` and `goals`. The [wallet migration](#wallet-migration) adds `wallets` and `transfers`. Follow it with the [subscriptions migration](#subscriptions-migration), [wishlist migration](#wishlist-migration), [debts migration](#debts-migration), [receipts migration](#receipts-migration), [transaction history migration](#transaction-history-migration) and [monthly budgets migration](#monthly-budgets-migration). Each row belongs to one authenticated user through `user_id`. Existing projects with the five base tables can go straight to the wallet migration.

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

### Wallet migration

Run [202612130001_wallets.sql](supabase/migrations/202612130001_wallets.sql) in the Supabase SQL Editor after the base schema. This applies to new and existing projects. It adds two tables with owner policies and a nullable `wallet_id` on expenses, income and recurring rules. It preserves existing rows. The built-in Main wallet is represented by a missing or null wallet ID.

The browser automatically upgrades local storage to version 11. If the server reports that the wallets table is missing, Main entries can still sync. Custom wallets, transfers and entries assigned to custom wallets stay queued on that device. **Local changes** indicates this state. Keep a JSON backup and retain browser storage until the migration runs. Select the sync indicator to retry after the migration.

### Subscriptions migration

After the wallet migration, run [202612130002_subscriptions.sql](supabase/migrations/202612130002_subscriptions.sql) once in the Supabase SQL Editor. It adds the subscriptions table, owner policies and a sync index. Until this table exists, subscriptions stay on the current device and other tables continue syncing. Select the sync indicator after applying the migration. Keep the browser data or a JSON backup until the changes sync.

### Wishlist migration

After subscriptions, run [202612130003_wishlist.sql](supabase/migrations/202612130003_wishlist.sql) in the Supabase SQL Editor. This adds the wishlist table, owner policies and a sync index. Until then, wishlist items remain on the current device. Recorded purchases still sync as ordinary expenses. Keep a full JSON backup and select the sync indicator after running the migration.

### Debts migration

Run [202612140001_debts.sql](supabase/migrations/202612140001_debts.sql) in the Supabase SQL Editor after the previous migrations. It adds a table for loans, shared bills and individual payments with owner policies and a sync index. The app stores these entries on the current device until the table exists. Select the sync indicator after applying the migration. Existing tables and entries are preserved.

### Receipts migration

Run [202612140002_receipts.sql](supabase/migrations/202612140002_receipts.sql) in the Supabase SQL Editor. This adds an owner-scoped table for compressed receipt images, indexed for sync. Photos stay on the device until the migration is applied. Select the sync indicator to upload queued photos. No storage bucket or OCR API key is needed.

### Transaction history migration

After the receipts migration, run [202612140003_transaction_history.sql](supabase/migrations/202612140003_transaction_history.sql) in the Supabase SQL Editor. It adds a separate history table with per-account access policies and a sync index. Existing transactions stay intact. Until the table exists, edits and deletions still sync through the expense and income tables, while their version history stays on this device. Keep browser data or a backup that includes history. Select the sync indicator after applying the migration to upload pending versions.

### Monthly budgets migration

After transaction history, run [202612150001_monthly_budgets.sql](supabase/migrations/202612150001_monthly_budgets.sql) in the Supabase SQL Editor. It adds a separate table for monthly settings. Each row belongs to one account and applies from a specified month. Category budgets and existing transactions stay intact.

Until the migration runs, monthly settings stay on this device and other tables continue syncing. Keep the browser data or download a JSON backup. Tap the sync indicator after applying the migration.

### Authentication settings

In the Supabase dashboard:

1. Under **Authentication → URL Configuration**, set the site URL for your deployment and add each development/deployment origin to the redirect URL allow list. For local development, add `http://localhost:5173`. The app sends the current origin as the OAuth and password-reset redirect target.
2. Enable **Email** sign-in. The current sign-up screen expects an immediate session; if email confirmations are enabled, confirm the account before signing in (or disable confirmations for the project).
3. To use **Continue with Google**, enable Google under **Authentication → Sign-in providers**, configure its OAuth credentials, and add Supabase's callback URL to the Google OAuth client.

## Using the app

After signing in, use the bottom navigation:

- **Home:** Change the displayed month, see total expenses grouped by category, review recent transactions, and add income. Select **Add expense** to record spending, or **View income** to edit a payment. Use the arrows on Daily spending to browse seven-day periods within the month. Select a bar to see a single day’s amount and select it again to return to the seven-day total.
- **Wallets** appear on Home. Choose **+ Wallet** to enter a name and an opening balance, or select a custom wallet to edit it. Main starts at zero and includes all previous entries. Balances include all recorded dates regardless of the month shown. Use **Transfer** to move money and **Transfers** to review or reverse it. Wallets linked to a loan, shared bill or payment stay available for its history. Move other linked entries, wishlist items, subscriptions and recurring rules and remove linked transfers before deleting a wallet.
- **Activity** shows income, expenses and net change for the selected month or all months. Select an ordinary row to edit or delete it. Select a shared expense to open its bill in Plan. The list displays the newest 200 matches. Totals include every match. Selecting a wallet also sets the default wallet for new entries from Activity.
- **Insights** includes Summary, Budget, Forecast, Calendar and Reports. Set an overall spending limit under **Budget** and individual category limits under **Settings → Categories**.
- **Plan** has five sections for Goals, Wishlist, Debts, Subscriptions and Recurring. The selected section persists in the current tab.
- **Settings:** Change the theme, manage categories and their budgets, back up or restore data, and sign out.

The sync indicator shows **Synced**, **Syncing**, **Offline**, **Local changes** or **Sync error**. Opening the app, reconnecting, or selecting the indicator checks the full account history for late uploads from offline devices. Routine background checks only fetch recent changes. Local edits are also synchronized automatically when the app is online, when connectivity returns, when the page becomes visible, and periodically while the app is open.

### Transaction history and recovery

- Open **Activity → History** to search changes across all months by note, date, wallet or category. For a single entry, open it and select **View edit history**. Khata starts recording changes when you use this release. Earlier edits cannot be reconstructed.
- Select **Review previous version** to compare the current entry with the proposed version. **Restore version** keeps the original transaction ID, updates totals and records a new change. The current receipt stays attached. Saving a version from the editor discards unsaved edits.
- Open **Activity → Recycle bin** to recover deleted expenses and income, including older deletions still in storage. Select **Review restore** and check the date, wallet and category before confirming. Transfers and shared bills have separate controls in Wallets and Plan.
- If a wallet or category is missing, the preview explains the fallback to Main or Uncategorized. If the entry or the proposed result changes on this device during review, open a fresh preview. Sync first to see changes from other devices.
- History records when a receipt changed and excludes image data. To recover a deleted expense with its photo, use **Undo** within ten seconds. Later recovery from the bin restores the transaction fields only.

### Debts and shared bills

- Open **Plan → Debts → + Loan**. Choose **I lent** or **I borrowed**, the person, date, amount, wallet and optional due date. Recording a loan updates the wallet immediately. Loans and repayments are separate from income and spending. These records are private to the account. Khata does not send requests or transfer money.
- Choose **Split bill** and enter the full amount once. Add friends and choose **Equal split** or **Custom amounts**. Equal splits distribute extra cents starting with you, then in list order. Custom splits assign you the remainder. Each share must be positive.
- If you paid, your wallet covers the whole bill. Each friend owes their share. If a friend paid, Khata tracks only what you owe the payer and updates your wallet when you settle. In both cases, Activity, budgets and spending totals include only your own share. Entering the same bill again as an expense would double count it.
- Search for a name or bill, then choose **Settle** to record a full or partial payment in any wallet. **Payment history → Undo** reverses a payment. Undo all payments before editing or deleting the original. Concurrent payments recorded offline on different devices can exceed a balance after syncing. The bill flags excess payments for review.
- Upcoming amounts appear in Calendar and the notification bell. Overdue balances are labeled in Plan. The wishlist preview includes overdue repayments and those you owe in the next 30 days. PDF and Excel statements show actual debt and bill movements separately from personal spending. CSV contains only your share as an expense. Use JSON to preserve the complete debt and settlement history.

### Wishlist and purchase planning

1. Open **Plan → Wishlist → + Add item**. Enter a name and estimated price. You can add a preferred wallet, savings, priority, target date, notes, a shopping link and a photo. Khata stores a compressed thumbnail with the item. An optional 48-hour wait delays purchase recording from the creation time. Target dates appear on the calendar and in the bell within three days.
2. **Set aside** adds to or withdraws from the allocation. **Goals** shows the combined total for goals and active wishlist items. Recording allocations leaves your wallet balances unchanged. Keep each amount in just one place so it counts once.
3. Choose **Reorder** and drag a handle or use the arrow buttons. **Share** lets you select names, estimated prices and links for the system share sheet or clipboard. Only these fields are shared. **Details & price history** lists the last 100 manually entered estimates.
4. **Review purchase** previews the price against the selected wallet and all wallets through today. It deducts other wishlist allocations, savings goals and 30 days of bills starting today. Future expenses, subscriptions and unposted recurring bills count separately. Listing a bill twice can overstate commitments. Future income and optional wishlist targets are excluded. The savings estimate uses net income after expenses across the previous three complete months, including empty months. The deadline estimate assumes monthly contributions starting today.
5. Confirm the actual price, wallet and category with **Record purchase**. Khata logs a single expense dated today and moves the item to **Purchased**. This only updates the tracker. The expense shares the item's ID, so edits in Activity update purchase history. Deleting the expense reopens the item with its previous allocation. Undo restores the purchase. Removing an item from purchase history leaves the expense intact.

### Subscriptions, alerts and Nepal preferences

- Select **Plan → Subscriptions → + Subscription** and enter the service, bill amount, cycle, first renewal and optional wallet. Choose an existing subscription to edit, pause, resume or delete tracking. Pausing affects Khata only. The next renewal uses the original billing day whenever possible. Active plans contribute 12, 4 or 1 bills to the annual estimate for monthly, quarterly or yearly billing respectively.
- Subscriptions are reminders. They appear in **Insights → Calendar** without changing spending, reports or wallet balances. Record the expense separately or use a recurring expense for monthly payments. A recurring rule and a subscription produce independent reminders.
- The **bell** displays the highest reached milestone for the overall budget and each category budget (80% or 100%) using spending through today. It also shows the next three days of renewals and unposted recurring entries, including today. Reading a reminder clears it for that occurrence or monthly milestone on this device.
- **Settings → Notifications → Device notifications** enables private alerts. Allow the Android prompt, then tap **Send test notification**. If alerts are blocked, tap **Open notification settings** and enable Khata and its **Budget and payment alerts** channel.
- **Android background reminders** work offline even with Khata closed. Choose a local reminder time (default 9 AM). Subscriptions, debt payments, recurring entries and wishlist targets get a reminder three days ahead and on the due date. Late additions can get an advance reminder inside that window. Items on the same date share one notification. Dismiss an item in the bell to stop reminders for that occurrence. Signing out or switching off device notifications cancels the schedule.
- Khata refreshes the next 366 days of reminders from the local ledger. Open Khata to pick up edits from other devices. Only dates, reminder time and delivery markers are stored by the Android scheduler. Android may delay [inexact alarms](https://developer.android.com/develop/background-work/services/alarms/schedule) to save battery. Reopen Khata after force-stopping it. Budget milestones and web alerts are checked while Khata is open or when you return.
- For an external calendar, use **Plan → Download renewal calendar** and import the `.ics` file into a calendar app. The file contains service names and renewals for the next 12 months at 9 AM local time, with a reminder three days ahead. Calendar apps may apply their own notification settings. The import is a snapshot. Later edits, pauses and deletions in Khata do not update it.
- **Settings → Nepal** controls rupee formatting and secondary Bikram Sambat dates on this device. The calendar shows the Gregorian day above the BS day. Select a day for its full BS date when supported by the converter. Billing cycles, stored dates and exports continue to use Gregorian dates. Changing the number display does not convert balances.
- **Quick entry** accepts `रु २५० चिया`, `Rs 250 tea` and `NPR 250 tea`. **Home → + Wallet** includes eSewa and Khalti name shortcuts for manual tracking.

### Monthly budgets and spending challenges

Open **Insights → Budget**, choose a month and select **Set monthly budget**. The limit and challenges repeat until the next change. **Edit budget** applies from the selected month. **Stop budget from this month** preserves earlier settings and any later changes already scheduled. Once a budget is active, tap the daily allowance on Home to open its details.

- **Spending** includes recorded expenses through today across all wallets, including uncategorized entries and your share of shared bills. Income, transfers, loans and repayments do not affect the limit. Category budgets remain independent.
- **Rollover** is optional. It adds the unused portion of last month’s base limit for one month only. Overspending never reduces the next limit. Future months show rollover as pending. Editing a prior expense recalculates the next month’s rollover.
- **Daily allowance** subtracts recorded spending and upcoming costs from the limit including rollover, divides by days remaining including today, rounds down to cents and stops at zero. **How this works** shows future-dated entries, upcoming recurring expenses and subscription renewals separately. A manually logged subscription can also appear as an upcoming renewal. Use **Insights → Forecast** to check cash balances, debt payments and reserved savings.
- **Month-end forecast** uses the larger of spending projected at the current daily pace and spending plus known upcoming costs. A future month shows planned costs. A completed month shows actual spending.
- **Challenges** can run together or separately. Set a percentage reduction against the previous full month’s recorded spending, a no-spend day goal, or both. A reduction target needs prior spending. A no-spend goal is capped at the number of days in the month. Filled dates have no spending recorded. Today counts provisionally and future days are excluded. Select a date to see its spending.
- **Budget history** compares the selected month with five previous months. Select a row to open an earlier month. The monthly settings and stop dates are included in standard JSON backups.

### Cash flow forecast

Open **Insights → Forecast** and choose 7, 30 or 90 days starting today. Drag across the chart or use the arrow keys to check a closing balance. All calculations run on the device using the latest local data. No database migration is needed for this feature.

- **Now** includes wallet opening balances and recorded cash movements through today. The forecast adds future entries, unposted recurring items, active subscription renewals and remaining dated repayments. Transfers affect only individual wallets. Separately entered bills and subscriptions count separately.
- **Repayments** use the original wallet or Main. Overdue amounts you owe count today. Undated debts and overdue payments owed to you are excluded. Expected payments can arrive late or never arrive.
- **Safe to spend per day** subtracts all outgoing commitments in the period and savings allocated to goals and active wishlist items from current cash. The estimate divides the remainder by the number of days, rounds down to cents and stops at zero. It excludes future income and does not enforce category budgets. Check individual wallets for shortfalls.
- **Try extra spending per day** adjusts the chart and totals for everyday spending starting today. The scenario leaves the scheduled wallet balances and timeline unchanged and clears when you leave Forecast. It never saves or syncs transactions.

### Insights and statements

- **Summary** compares spending through today with the same dates in the previous month, stopping at that month's last day. Past months use complete months. The month-end estimate multiplies the daily average so far by the number of days in the month. Days without recorded spending count toward the average. This estimate does not model future payments.
- **Calendar** shows daily spending by shade. Select a day for its income, spending, net change, transfers and scheduled entries. Create monthly rules in **Plan** to see upcoming payments. A rule due on the 31st falls on the last day of a shorter month.
- **Reports** defaults to the selected month. Choose a week (Sunday through Saturday), year or custom range to change the preview. Both endpoints are included. Statements use every recorded entry across all wallets for those dates, including future-dated records. Unposted scheduled entries are excluded. Transfers appear separately and never change income or spending.
- **Download PDF** creates a printable statement. The browser renders cells with characters outside ASCII using device fonts, so those cells are images in the PDF. **Download Excel** creates a workbook with Summary, Transactions, Transfers and Debt activity sheets, including numeric amounts and filterable rows. Both downloads are generated on the device using the locally available data. Sync first to include recent edits from other devices.

### Privacy and app lock

Open **Settings → Privacy & app lock** in the browser or installed app you want to protect. The settings are local to this account and browser profile. Set up other devices separately. This feature requires no Supabase migration.

1. Select **Set up app lock**, enter your six-digit PIN twice and choose an idle timeout of 1, 5, 15 or 30 minutes. Save the one-time recovery code somewhere private before enabling the lock. Khata locks immediately so you can check your PIN.
2. On supported devices choose **Enable device unlock**. Confirm your current PIN, then follow the device prompt. The browser uses [WebAuthn](https://www.w3.org/TR/webauthn-3/) on HTTPS or localhost. Your device may offer fingerprint, face recognition or its screen lock. You can always use the Khata PIN. Removing device unlock in Khata stops accepting that credential here. You may also remove the passkey in your device settings.
3. Select the padlock in the header to lock all open Khata tabs for this account. A new tab or reload starts locked. Switching away covers the screen immediately. Returning before the idle timeout preserves your draft. After the timeout, the app closes unsaved drafts and asks you to unlock again.
4. Five unsuccessful PIN attempts start a 30-second delay. Further failures increase the delay up to five minutes. **Forgot PIN?** accepts the recovery code, removes the local lock and keeps your records. Changing your PIN replaces your recovery code. Keep the new code safe. Signing out or resetting your Supabase password leaves app lock in place.

The eye button hides amounts in summaries, lists and alerts. Percentages, chart shapes, notes, editing fields, receipts and exported files can still reveal information. Showing amounts again does not require the PIN while the app is unlocked.

App lock restricts the Khata interface. Local records, backups and the existing Supabase session remain separate from this lock. It does not encrypt your files or protect browser storage from someone with access to your device. The local PIN verifier uses a random salt and PBKDF2-SHA256 with 600,000 iterations. The PIN, recovery code and device verification settings are excluded from sync and backups. Clearing browser data can erase unsynced records.

### Receipt photos and scanning

1. Open **Add expense** or edit an expense. Select **Receipt** to take a photo on a supported device or choose a JPEG, PNG or WebP up to 12 MB. Each expense can have one compressed photo. Keep the original separately if you need a full-resolution copy.
2. Optionally select **Scan**. The scanner uses Tesseract.js with the English model. It looks for a merchant, a labeled total and a Gregorian date with a four-digit year, using day-first order for local dates. Use a well-lit, upright photo. Review the suggested fields and select **Apply these fields** to replace the matching form values. You can edit them before saving.
3. In **Activity → Filters**, choose **Only expenses with receipts**. Open a result and select **View receipt** to enlarge, replace or remove the attachment. Save changes to confirm. Duplicating expenses leaves the photo behind. Undoing a deletion restores the photo with the expense.

Recognition runs locally after the app finishes caching its scanner files. Photos sync to the signed-in account when available. Raw OCR text is temporary. Full JSON backups include receipt photos and should be kept private. CSV, PDF and Excel files exclude the images.

### Mobile entry and shortcuts

- Open **Add expense** or **Add income**. Touch devices up to 840 pixels wide start with the number pad. Use the nine-dot control to switch between the pad and your keyboard.
- Choose **Quick entry** and type an amount followed by a description, such as `250 coffee`. Khata suggests an existing expense category from its name or common keywords when there is a single match. Select a different category or tap the selected one to clear it. Confirm the entry to save it.
- In Recent activity or Activity, swipe right to edit or swipe left to reveal **Delete**. Tap **Undo** within ten seconds of deleting an expense or income to restore the same entry. The undo action is available in the current session.
- Long-press a row or open it and select **Duplicate**. The copy starts with today’s date. Review it and save to create a separate entry.
- Swipe the month heading to change months. The arrow buttons also work.
- On supported installed PWAs, use the app icon shortcuts to open an expense or income draft directly.

## Backup and import formats

Use **Settings → Backup & restore** before clearing browser data or moving to another account/device.

### Full JSON backup

The recommended backup contains active expenses, receipt photos, income, categories (including budgets and colors), monthly limits and challenges, recurring rules, savings goals, wallets, transfers, subscriptions, debts, shared bills, repayments and wishlist items including thumbnails. Older backups without wallet information use Main. By default, the file excludes edit history, deleted rows and local sync metadata. Restore merges items by ID, keeps newer local versions and queues new or updated active rows for sync. Items absent from the backup stay on the device.

Select **Include edit history and deleted transactions** before downloading to preserve past amounts, notes and recycle bin entries. Keep this file private. Importing a bin only fills missing records on this device. Archived deletions never queue a delete for another device. Recover a transaction from the bin to sync it as an active entry.

### Expense CSV

Expense CSV files require `date` and `amount`. The optional fields are `category`, `note` and `wallet`. The export includes a wallet column when any expense uses a custom wallet.

```csv
date,amount,category,note,wallet
2026-12-01,12.50,Transport,Bus,Cash
```

Use `YYYY-MM-DD` dates and decimal points for amounts. Quote amounts containing thousands separators, such as `"1,250.50"`. Invalid dates and amounts are skipped. Import creates unknown categories and wallets. New wallets start at zero. Missing wallet names use Main. Duplicate detection includes the wallet. Use JSON to preserve opening balances, transfers and other record types.

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server. |
| `npm run build` | Type-check the app and create the production build in `dist/`. |
| `npm run android:apk` | Build and sign the Android APK with widgets. |
| `npm run android:sync` | Bundle web assets and update the Android project. |
| `npm run preview` | Serve the production build locally for a preview. |
| `npm test` | Run local regression tests with Node.js 22.6+ (no Supabase account required). |
| `npm run lint` | Run Oxlint. |
| `npm run check` | Run lint, Node tests, TypeScript checks and the production build. |
| `npm run test:e2e` | Run Playwright at desktop and phone sizes. |

The PWA service worker is generated as part of the production build. Deploy the contents of `dist/` to a static host configured to serve `index.html` for app routes. Use HTTPS in production so browsers can install the PWA and run its service worker.

The sign-in screen loads first. Account data and navigation load once the app identifies the account. Charts, Plan, and Settings load on demand. The service worker precaches these files for offline use, so the first installation still downloads the full app.

## Android app and widgets

### Install and sign in

1. Transfer the signed `android/Khata.apk` to an Android phone and open it in Files. Android may prompt you to allow installation from the file manager. The minimum Android SDK is 24. Use an up-to-date Android System WebView.
2. Sign in online with the same account you use on the web. Wait for **Synced** before comparing the two apps. Each has separate local storage. Sync pending browser changes first and set up the PIN, privacy settings and widget preferences on the phone. The APK includes its web assets and works offline after the initial sign-in.
3. For Google sign-in, email confirmation and password recovery, add `app.khata.ledger://auth/callback` to **Supabase → Authentication → URL Configuration → Redirect URLs** alongside the web URLs. Keep the existing site URL. The Android client uses [Supabase mobile deep links](https://supabase.com/docs/guides/auth/native-mobile-deep-linking) and PKCE. Open the link on the device where the flow started. Existing email and password sign-in works without this addition.

### Use the widgets

Open **Settings → Home screen widgets** in the Android app and tap **+ Pin** beside any of the six widgets. If your launcher requires manual placement, long-press a blank part of the home screen, open **Widgets** and find Khata.

| Widget | What you see | What a tap opens |
| --- | --- | --- |
| Quick Add | Expense and income shortcuts | A draft for the selected entry, or Activity from the K |
| Budget | Daily allowance, budget used and amount left or over budget. Without a budget, today’s and this month’s spending | Monthly budget in Insights |
| Total Balance | Combined balance across wallets as of today, plus this month’s expenses and income | Home |
| Today | Daily net, expense count, expenses and income | Activity, or a new entry when you tap Expenses or Income |
| This Week | Weekly net, daily spending bars from Sunday through Saturday, expenses and income | Weekly report |
| This Month | Monthly net, expenses and income | Monthly report |

Net is income minus expenses through today. Wallet transfers leave these totals unchanged. The Total Balance widget includes opening balances and wallet cash flows. Its dial and footer cover the current month. The four summary dials show the percentage of income spent, with **No income** when income is zero and **>100%** when spending exceeds income. The Budget dial measures spending against your budget.

Amounts are hidden by default. Enable **Show amounts on the home screen** only if you want your financial totals visible to anyone who sees your home screen. Hiding amounts, enabling app lock or signing out clears all widget figures and charts. Widgets show a snapshot from this device. Open Khata to refresh after changes on another device. Periodic updates hide outdated totals.

Android uses the system document picker for saving backups, statements and calendar files. Device verification depends on the WebView. Native device notifications, PIN lock and in-app alerts work independently.

### Build and update

Use Node.js 22.12+, JDK 21, Android SDK platform 36, platform tools and build tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME`, then configure the public Supabase values in `.env.local` as above. Run from the project root.

```sh
npm ci
npm run android:apk
```

The first build creates a local signing key and a random password inside `android/.signing/`. **Back up this directory privately.** Keep both files together in encrypted storage and exclude them from commits and shared downloads. Future updates require the same key and package ID. The build uses the nearest reachable v-prefixed Git tag, defaulting to v1.1.0 before the first tag. Set `KHATA_TAG=v1.1.1` to build a specific release. Install the newer APK over the old one to retain app storage. Uninstalling can erase unsynced data.

`npm run android:apk` includes a fresh web bundle, Capacitor sync, Robolectric widget and update tests and a signed release build. Only the APK in `android/Khata.apk` needs to be transferred. The APK and private key are excluded from Git. For Android Studio development, run `npm run android:sync` then `npx cap open android`. The Android bundle lives in `dist-android/` and excludes the PWA service worker. Deploying the website leaves installed APKs unchanged.

### In-app Android updates

Install the signed **1.1.0** APK over the original app once. Keep the app installed so your local records and settings stay in place. Wait for sync before updating. Future releases appear in **Settings → About Khata**, with the installed and latest versions, release notes and **Check for updates**.

Khata checks [the latest public GitHub release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) when you open the unlocked ledger. A returning session checks again after an hour. No account details or financial records are sent to GitHub. Tap **Later** to hide the notice for this session, or **Download update** to fetch the APK. Khata checks the size, SHA-256, package name, version and signing certificate. **Install update** opens the [Android installation flow](https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls()). If prompted, allow installation from Khata, return to the app and confirm the update. You can revoke that permission afterwards.

#### Configure releases once

1. Back up `android/.signing/` privately on the original build machine. The workflow checks the public certificate fingerprint against the original Khata APK. Keep the key and password out of Git, issue reports, screenshots and release assets.
2. Verify that the [repository Actions secrets](https://github.com/SupremShrestha/ExpenseTracker2.0/settings/secrets/actions) include `SUPABASE_URL` and `SUPABASE_ANON_KEY`, as used by the existing keep-awake workflow. Use only the public Supabase key for the app.
3. To let GitHub Actions sign releases, store the original keystore and password as two additional Actions secrets. Only do this if you trust the repository's workflows and everyone who can change them. With [GitHub CLI](https://cli.github.com/manual/gh_secret_set) installed and signed in, run these commands from the project root. They send the secrets directly to this repository without printing them.

```sh
base64 < android/.signing/khata.p12 | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 --repo SupremShrestha/ExpenseTracker2.0
gh secret set ANDROID_KEYSTORE_PASSWORD --repo SupremShrestha/ExpenseTracker2.0 < android/.signing/password
```

#### Ship an update

Push to `main` or merge a pull request into it. Each push triggers [Android release](https://github.com/SupremShrestha/ExpenseTracker2.0/actions/workflows/android-release.yml). The first line of the last commit message becomes the public release notes shown on phones. Pull requests run the checks without publishing.

1. GitHub [queues pushes](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) so each run can see tags created by earlier runs. The workflow takes the highest stable Android version tag and advances it by one, including when the previous tag has no APK. For example, `v1.1.1` becomes `v1.1.2` and `v1.1.999` becomes `v1.2.0`. Rerunning an already released commit skips publication.
2. The workflow runs the web and browser checks alongside the Android tests and unsigned build. Both Android jobs use [setup-android](https://github.com/android-actions/setup-android) to install the required SDK packages. Only the signing job receives the keystore and password, after both sets of checks pass.
3. The signing job verifies the APK signature and certificate fingerprint. [GitHub CLI](https://cli.github.com/manual/gh_release_create) uploads `Khata.apk` to a draft for the exact pushed commit before publishing it as the latest release. Check [Releases](https://github.com/SupremShrestha/ExpenseTracker2.0/releases) for the attached APK, then use **Settings → About Khata → Check for updates** on the phone.

If a check fails, open the failed step in Actions. Retry a temporary failure with **Re-run failed jobs**, or push a fix to `main`. Re-running a workflow from an older commit uses its original configuration. There is no need to create a tag or release manually.

To keep signing local, disable the Android release workflow before pushing. Build the next version with the original key, for example `KHATA_TAG=v1.1.2 npm run android:apk`. Attach `android/Khata.apk` to a draft for the matching tag before publishing it as latest.

## Testing changes

Run `npm run check` after installing dependencies. The Node tests use an in-memory IndexedDB and simulated sync responses. They cover database upgrades, offline writes, recurring rules, version recovery, recycle bin restores, history sync before and after migration, spending comparisons, budget rollover, daily allowances, calendar previews, forecast balances and shortfalls, receipt parsing and sync, app lock and recovery, statement totals, validation and backup restores.

Install Chromium once with `npx playwright install chromium`, then run `npm run test:e2e`. On a machine with Google Chrome installed, you can use `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` instead.

Playwright starts Vite on `127.0.0.1:4179` with local test values for Supabase. It visits the real sign-in screens and uses a separate test page to exercise the account UI with cloud sync disabled. Each test has a fresh browser profile. The test page stays out of the production build.

GitHub Actions runs both suites on pull requests and pushes to `main`.

## Project structure

```text
src/
  main.tsx               Browser entry point
  app/                   Authentication gate, account lifecycle, navigation and shell
  features/
    auth/                Login, recovery and offline account selection
    dashboard/           Overview and weekly spending chart
    transactions/        Expenses, income, activity filters, history and recycle bin
    receipts/            Image preparation, OCR and review
    privacy/             Local app lock, device verification and amount masking
    insights/            Spending comparisons, budgets, charts, calendar and reports
    planning/            Wishlist, subscriptions, recurring rules and savings goals
    debts/               Loans, split bills and payment history
    notifications/       Budget and renewal alerts, read state and device delivery
    settings/            Preferences, category management and backup controls
    wallets/             Wallet balances, transfers and wallet selection
  domain/                Transaction model and integer-cent money calculations
  components/            Shared form controls, dialogs, navigation and branding
  hooks/                 Reactive reads, database context, save state and themes
  database/              IndexedDB schema, migrations, queries, writes and wallet balances
  services/              Supabase sync, recurring entries and CSV/JSON backups
    reports/             On-device PDF and Excel generation
  utils/                 Local dates, formatting and validation
  styles/                App styles and theme variables
tests/                   Node regression tests and browser workflows
vite.config.ts           Vite and PWA configuration
playwright.config.ts     Browser profiles and isolated test server
```

Keep screen-specific code in its feature folder. For reactive reads, add a query in `database/queries.ts` and expose it through `hooks/useData.ts`. Use `database/writes.ts` for edits from forms so timestamps, pending changes and soft deletes stay consistent. Keep file dialogs in Settings and format handling in `services/backup/`.

## Troubleshooting

- **The app does not start or Supabase reports a missing URL/key:** Check that `.env.local` is in the repository root, both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set, and restart Vite.
- **The sync indicator shows an error:** Check the displayed error, confirm tables and column names match the base schema and all migrations, and make sure RLS is enabled with the owner policies and authenticated grants.
- **Sign-up says email confirmation is enabled:** Confirm the new account from its email, or change the Supabase Email provider setting to disable confirmations.
- **Google sign-in or password reset returns to an error page:** Check the Supabase redirect allow list and provider callback configuration.
- **Changes stay offline:** Local changes remain on the current browser profile until it can reach Supabase. Reconnect and reopen the app or select the sync indicator. Back up data before clearing site storage; IndexedDB is stored by the browser per site.
- **A different account is used on the same browser:** Each account has separate local storage. Signing out or switching accounts keeps unsynced edits on this device. Sign back in to the original account to sync them. An existing installation keeps its original database for the recorded owner.
