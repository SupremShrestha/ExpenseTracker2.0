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

export type AccountDb = Dexie & {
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

const now = () => new Date().toISOString();
export const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------- expenses ----------
export async function addExpense(db: AccountDb, input: {
  amount: number;
  note?: string;
  category_id?: string | null;
  spent_on?: string;
}) {
  const t = now();
  await db.expenses.add({
    id: crypto.randomUUID(),
    category_id: input.category_id ?? null,
    amount: round2(input.amount),
    note: input.note ?? '',
    spent_on: input.spent_on ?? today(),
    created_at: t,
    updated_at: t,
    deleted_at: null,
    dirty: 1,
  });
}

export async function updateExpense(
  db: AccountDb,
  id: string,
  patch: Partial<Pick<Expense, 'amount' | 'note' | 'category_id' | 'spent_on'>>
) {
  await db.expenses.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Soft delete, so the deletion can sync to other devices
export async function deleteExpense(db: AccountDb, id: string) {
  const t = now();
  await db.expenses.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

// ---------- categories ----------
// Returns the new category's id so callers can select it straight away.
export async function addCategory(db: AccountDb, name: string, color: string | null = null) {
  const t = now();
  const id = crypto.randomUUID();
  await db.categories.add({
    id,
    name: name.trim(),
    color,
    budget: null,
    created_at: t,
    updated_at: t,
    deleted_at: null,
    dirty: 1,
  });
  return id;
}

export async function updateCategory(
  db: AccountDb,
  id: string,
  patch: Partial<Pick<Category, 'name' | 'color' | 'budget'>>
) {
  await db.categories.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Soft delete. Expenses and recurring rules in this category become
// Uncategorized, and are marked dirty so that change syncs everywhere.
export async function deleteCategory(db: AccountDb, id: string) {
  const t = now();
  await db.transaction('rw', db.categories, db.expenses, db.recurring, async () => {
    await db.expenses
      .where('category_id')
      .equals(id)
      .modify({ category_id: null, updated_at: t, dirty: 1 });
    await db.recurring
      .where('category_id')
      .equals(id)
      .modify({ category_id: null, updated_at: t, dirty: 1 });
    await db.categories.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
  });
}

// ---------- recurring rules (expenses or income) ----------
export async function addRecurring(db: AccountDb, input: {
  kind: 'expense' | 'income';
  amount: number;
  note: string;
  category_id: string | null;
  day_of_month: number;
  starts_on: string;
}) {
  const t = now();
  await db.recurring.add({
    id: crypto.randomUUID(),
    kind: input.kind,
    category_id: input.kind === 'income' ? null : input.category_id,
    amount: round2(input.amount),
    note: input.note,
    day_of_month: input.day_of_month,
    starts_on: input.starts_on,
    created_at: t,
    updated_at: t,
    deleted_at: null,
    dirty: 1,
  });
}

// Changes apply to entries created from now on. Entries already created stay as they are.
export async function updateRecurring(
  db: AccountDb,
  id: string,
  patch: Partial<
    Pick<Recurring, 'amount' | 'note' | 'category_id' | 'day_of_month' | 'starts_on'>
  >
) {
  await db.recurring.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Stops future entries. Entries already created stay.
export async function deleteRecurring(db: AccountDb, id: string) {
  const t = now();
  await db.recurring.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

// ---------- income ----------
export async function addIncome(db: AccountDb, input: { amount: number; note: string; received_on: string }) {
  const t = now();
  await db.income.add({
    id: crypto.randomUUID(),
    amount: round2(input.amount),
    note: input.note,
    received_on: input.received_on,
    created_at: t,
    updated_at: t,
    deleted_at: null,
    dirty: 1,
  });
}

export async function updateIncome(
  db: AccountDb,
  id: string,
  patch: Partial<Pick<Income, 'amount' | 'note' | 'received_on'>>
) {
  await db.income.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

export async function deleteIncome(db: AccountDb, id: string) {
  const t = now();
  await db.income.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

// ---------- savings goals ----------
export async function addGoal(db: AccountDb, input: {
  name: string;
  target: number;
  saved: number;
  deadline: string | null;
}) {
  const t = now();
  await db.goals.add({
    id: crypto.randomUUID(),
    name: input.name.trim(),
    target: round2(input.target),
    saved: round2(input.saved),
    deadline: input.deadline,
    created_at: t,
    updated_at: t,
    deleted_at: null,
    dirty: 1,
  });
}

export async function updateGoal(
  db: AccountDb,
  id: string,
  patch: Partial<Pick<Goal, 'name' | 'target' | 'saved' | 'deadline'>>
) {
  await db.goals.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Add (positive) or take out (negative) money. Never goes below 0.
export async function adjustGoal(db: AccountDb, id: string, delta: number) {
  await db.transaction('rw', db.goals, async () => {
    const g = await db.goals.get(id);
    if (!g) return;
    await db.goals.update(id, {
      saved: Math.max(0, round2(g.saved + delta)),
      updated_at: now(),
      dirty: 1,
    });
  });
}

export async function deleteGoal(db: AccountDb, id: string) {
  const t = now();
  await db.goals.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}