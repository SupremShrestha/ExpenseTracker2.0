import Dexie, { type EntityTable } from 'dexie';

export interface Category {
  id: string;
  name: string;
  color: string | null;
  budget: number | null; // monthly limit, null = no budget
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1; // 1 = has local changes not yet pushed to Supabase
}

export interface Expense {
  wallet_id?: string | null;
  id: string;
  category_id: string | null;
  amount: number;
  note: string;
  spent_on: string; // 'YYYY-MM-DD', local date
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1;
}

export interface Recurring {
  wallet_id?: string | null;
  id: string;
  kind: 'expense' | 'income';
  category_id: string | null;
  amount: number;
  note: string;
  day_of_month: number; // 1-31 (clamped to the month's last day)
  starts_on: string; // 'YYYY-MM-DD'
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1;
}

export interface Income {
  wallet_id?: string | null;
  id: string;
  amount: number;
  note: string;
  received_on: string; // 'YYYY-MM-DD'
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  saved: number;
  deadline: string | null; // 'YYYY-MM-DD'
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1;
}

interface SyncRecord {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1;
}

export interface Wallet extends SyncRecord {
  name: string;
  opening_cents: number;
}

export interface Transfer extends SyncRecord {
  from_wallet_id: string | null;
  to_wallet_id: string | null;
  amount_cents: number;
  transferred_on: string;
}

export interface Subscription extends SyncRecord {
  name: string;
  amount_cents: number;
  interval_months: 1 | 3 | 12;
  first_due: string;
  paused: boolean;
  wallet_id: string | null;
}

export interface Wish extends SyncRecord {
  name: string;
  price_cents: number;
  saved_cents: number;
  priority: 'Essential' | 'Want' | 'Luxury';
  target_on: string | null;
  wallet_id: string | null;
  note: string;
  link: string;
  photo: string;
  price_log: string;
  position: number;
  cooling: boolean;
}

export interface DebtEntry extends SyncRecord {
  kind: 'lent' | 'borrowed' | 'split' | 'settlement';
  parent_id: string | null;
  person: string; // Split payer, empty when the user paid
  amount_cents: number;
  recorded_on: string;
  due_on: string | null;
  note: string;
  wallet_id: string | null;
  category_id: string | null;
  shares: string; // Serialized shares of the other participants
}

// A receipt shares its expense ID. Photos stay out of transaction queries.
export interface Receipt extends SyncRecord {
  photo: string;
}

export interface Revision extends SyncRecord {
  transaction_id: string;
  kind: 'expense' | 'income';
  action: 'edit' | 'delete' | 'restore' | 'revert' | 'category' | 'import' | 'purchase';
  previous: string;
  next: string;
  receipt_change: 'added' | 'removed' | 'replaced' | null;
}

// id is the first month (YYYY-MM) for which these settings apply.
export interface Budget extends SyncRecord {
  limit_cents: number;
  rollover: boolean;
  reduce_percent: number;
  free_days: number;
}

export type AccountDb = Dexie & {
  budgets: EntityTable<Budget, 'id'>;
  history: EntityTable<Revision, 'id'>;
  receipts: EntityTable<Receipt, 'id'>;
  debts: EntityTable<DebtEntry, 'id'>;
  wishlist: EntityTable<Wish, 'id'>;
  subscriptions: EntityTable<Subscription, 'id'>;
  wallets: EntityTable<Wallet, 'id'>;
  transfers: EntityTable<Transfer, 'id'>;
  expenses: EntityTable<Expense, 'id'>;
  categories: EntityTable<Category, 'id'>;
  recurring: EntityTable<Recurring, 'id'>;
  income: EntityTable<Income, 'id'>;
  goals: EntityTable<Goal, 'id'>;
  meta: EntityTable<{ key: string; value: string }, 'key'>;
};

function createDb(name: string) {
  const db = new Dexie(name) as AccountDb;
  db.version(1).stores({
    expenses: 'id, spent_on, category_id, updated_at, dirty',
    categories: 'id, updated_at, dirty',
    meta: 'key',
  });

  db.version(2).stores({
    expenses: 'id, spent_on, category_id, updated_at, dirty',
    categories: 'id, updated_at, dirty',
    recurring: 'id, category_id, updated_at, dirty',
    meta: 'key',
  });

  db.version(3).stores({
    expenses: 'id, spent_on, category_id, updated_at, dirty',
    categories: 'id, updated_at, dirty',
    recurring: 'id, category_id, updated_at, dirty',
    income: 'id, received_on, updated_at, dirty',
    goals: 'id, updated_at, dirty',
    meta: 'key',
  });

  // v4: recurring rules can now be income. Existing rules are expenses.
  db.version(4)
    .stores({
      expenses: 'id, spent_on, category_id, updated_at, dirty',
      categories: 'id, updated_at, dirty',
      recurring: 'id, category_id, updated_at, dirty',
      income: 'id, received_on, updated_at, dirty',
      goals: 'id, updated_at, dirty',
      meta: 'key',
    })
    .upgrade(async (tx) => {
      await tx
        .table('recurring')
        .toCollection()
        .modify((r: any) => {
          if (!r.kind) r.kind = 'expense';
        });
    });

  // A missing or null wallet_id means Main. Existing queued writes need no rewrite.
  db.version(5).stores({
    wallets: 'id, updated_at, dirty',
    transfers: 'id, transferred_on, updated_at, dirty',
    expenses: 'id, spent_on, category_id, updated_at, dirty, wallet_id',
    income: 'id, received_on, updated_at, dirty, wallet_id',
    recurring: 'id, category_id, updated_at, dirty, wallet_id',
  });

  db.version(6).stores({
    subscriptions: 'id, wallet_id, updated_at, dirty',
  });
  db.version(7).stores({
    wishlist: 'id, wallet_id, target_on, position, updated_at, dirty',
  });
  db.version(8).stores({
    debts: 'id, kind, parent_id, recorded_on, wallet_id, category_id, updated_at, dirty',
  });
  db.version(9).stores({
    receipts: 'id, deleted_at, updated_at, dirty',
  });
  db.version(10).stores({
    history: 'id, [kind+transaction_id], created_at, updated_at, dirty',
    expenses: 'id, spent_on, category_id, updated_at, dirty, wallet_id, deleted_at',
    income: 'id, received_on, updated_at, dirty, wallet_id, deleted_at',
  });
  db.version(11).stores({ budgets: 'id, updated_at, dirty' });
  return db;
}

// Keep the original database in place for its recorded owner, including
// unsynced rows. Other accounts never read or clear its finance tables.
export async function openAccountDb(userId: string): Promise<AccountDb> {
  if (!userId) throw new Error('Missing account ID.');
  const legacy = createDb('expense-tracker');
  try {
    const owner = await legacy.meta.get('user_id');
    if (owner?.value === userId) return legacy;
  } catch (error) {
    legacy.close();
    throw error;
  }
  legacy.close();

  const db = createDb(`expense-tracker:${userId}`);
  try {
    await db.open();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
