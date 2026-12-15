import { nextTime, recordChange, type Deletion } from "./history.ts";
export { restoreTransaction, type Deletion } from "./history.ts";
import { writeReceipt } from "./receipts.ts";
import { fromCents, MAX_CENTS, toCents } from '../domain/money.ts';
import type { TransactionKind } from '../domain/transactions';
import type { AccountDb, Category, Expense, Recurring, Income, Goal } from './schema';
import { today } from '../utils/dates.ts';

const now = () => new Date().toISOString();
function storedAmount(value: number) {
  const cents = toCents(value);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS) {
    throw new RangeError("Amount outside supported range");
  }
  return fromCents(cents);
}

// The UI works with one transaction shape. Keep decimal units and the
// original date columns at the storage boundary for sync and backups.
export async function saveTransaction(db: AccountDb, input: {
  kind: TransactionKind;
  id?: string;
  date: string;
  amountCents: number;
  receipt?: string | null;
  note: string;
  categoryId: string | null;
  walletId: string | null;
}) {
  const { id, date, amountCents, note } = input;
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_CENTS) {
    throw new RangeError("Invalid transaction amount");
  }
  const amount = fromCents(amountCents);
  if (input.kind === "income") {
    const data = { wallet_id: input.walletId, amount, note, received_on: date };
    return id ? updateIncome(db, id, data) : addIncome(db, data);
  }
  const data = { wallet_id: input.walletId, amount, note, spent_on: date, category_id: input.categoryId };
  if (id) return updateExpense(db, id, data, input.receipt);
  return db.transaction("rw", db.expenses, db.receipts, async () => {
    const expenseId = await addExpense(db, data);
    if (input.receipt) await writeReceipt(db, expenseId, input.receipt, now());
  });
}

export function deleteTransaction(db: AccountDb, kind: TransactionKind, id: string) {
  const table = kind === "income" ? db.income : db.expenses;
  return db.transaction("rw", table, db.receipts, db.history, async (): Promise<Deletion | null> => {
    const current = await table.get(id);
    if (!current || current.deleted_at) return null;
    const deletedAt = nextTime(current);
    const patch = { deleted_at: deletedAt, updated_at: deletedAt, dirty: 1 as const };
    await table.update(id, patch);
    const receipt = kind === "expense" ? (await db.receipts.get(id))?.photo : undefined;
    if (receipt) await writeReceipt(db, id, null, deletedAt);
    await recordChange(db, current, { ...current, ...patch }, "delete", receipt ? "removed" : null);
    return { kind, id, deletedAt, receipt };
  });
}

// ---------- expenses ----------
export async function addExpense(db: AccountDb, input: {
  amount: number;
  note?: string;
  category_id?: string | null;
  spent_on?: string;
  wallet_id?: string | null;
}) {
  const t = now();
  return db.expenses.add({
    id: crypto.randomUUID(),
    category_id: input.category_id ?? null,
    amount: storedAmount(input.amount),
    wallet_id: input.wallet_id ?? null,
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
  patch: Partial<Pick<Expense, 'wallet_id' | 'amount' | 'note' | 'category_id' | 'spent_on'>>,
  receipt?: string | null
) {
  if (patch.amount !== undefined) patch = { ...patch, amount: storedAmount(patch.amount) };
  await db.transaction("rw", db.expenses, db.history, db.receipts, async () => {
    const before = await db.expenses.get(id);
    if (!before || before.deleted_at) throw new Error("Expense no longer exists.");
    const after = { ...before, ...patch, updated_at: nextTime(before), dirty: 1 as const };
    const photo = receipt === undefined ? undefined : (await db.receipts.get(id))?.photo || null;
    const change = photo === receipt ? null : !receipt ? "removed" : photo ? "replaced" : "added";
    if (change && receipt !== undefined) await writeReceipt(db, id, receipt, after.updated_at);
    await db.expenses.put(after);
    await recordChange(db, before, after, "edit", change);
  });
}

// Soft delete, so the deletion can sync to other devices
export async function deleteExpense(db: AccountDb, id: string) {
  return deleteTransaction(db, "expense", id);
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
  if (patch.budget != null) patch = { ...patch, budget: storedAmount(patch.budget) };
  await db.categories.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Soft delete. Expenses and recurring rules in this category become
// Uncategorized, and are marked dirty so that change syncs everywhere.
export async function deleteCategory(db: AccountDb, id: string) {
  const t = now();
  await db.transaction('rw', [db.categories, db.expenses, db.recurring, db.debts, db.history], async () => {
    const affected = await db.expenses.where("category_id").equals(id).and(row => !row.deleted_at).toArray();
    const updates = affected.map(row => ({ ...row, category_id: null, updated_at: nextTime(row), dirty: 1 as const }));
    await db.expenses.bulkPut(updates);
    await Promise.all(affected.map((row, i) => recordChange(db, row, updates[i], "category")));
    await db.recurring
      .where('category_id')
      .equals(id)
      .modify({ category_id: null, updated_at: t, dirty: 1 });
    await db.debts.where("category_id").equals(id)
      .modify({ category_id: null, updated_at: t, dirty: 1 });
    await db.categories.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
  });
}

// ---------- recurring rules (expenses or income) ----------
export async function addRecurring(db: AccountDb, input: {
  kind: 'expense' | 'income';
  wallet_id?: string | null;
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
    amount: storedAmount(input.amount),
    wallet_id: input.wallet_id ?? null,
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
    Pick<Recurring, 'wallet_id' | 'amount' | 'note' | 'category_id' | 'day_of_month' | 'starts_on'>
  >
) {
  if (patch.amount !== undefined) patch = { ...patch, amount: storedAmount(patch.amount) };
  await db.recurring.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Stops future entries. Entries already created stay.
export async function deleteRecurring(db: AccountDb, id: string) {
  const t = now();
  await db.recurring.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}

// ---------- income ----------
export async function addIncome(db: AccountDb, input: { amount: number; note: string; received_on: string; wallet_id?: string | null }) {
  const t = now();
  await db.income.add({
    id: crypto.randomUUID(),
    amount: storedAmount(input.amount),
    wallet_id: input.wallet_id ?? null,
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
  patch: Partial<Pick<Income, 'wallet_id' | 'amount' | 'note' | 'received_on'>>
) {
  if (patch.amount !== undefined) patch = { ...patch, amount: storedAmount(patch.amount) };
  await db.transaction("rw", db.income, db.history, async () => {
    const before = await db.income.get(id);
    if (!before || before.deleted_at) throw new Error("Income no longer exists.");
    const after = { ...before, ...patch, updated_at: nextTime(before), dirty: 1 as const };
    await db.income.put(after);
    await recordChange(db, before, after, "edit");
  });
}

export async function deleteIncome(db: AccountDb, id: string) {
  return deleteTransaction(db, "income", id);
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
    target: storedAmount(input.target),
    saved: storedAmount(input.saved),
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
  if (patch.target !== undefined) patch = { ...patch, target: storedAmount(patch.target) };
  if (patch.saved !== undefined) patch = { ...patch, saved: storedAmount(patch.saved) };
  await db.goals.update(id, { ...patch, updated_at: now(), dirty: 1 });
}

// Add (positive) or take out (negative) money. Never goes below 0.
export async function adjustGoal(db: AccountDb, id: string, delta: number) {
  await db.transaction('rw', db.goals, async () => {
    const g = await db.goals.get(id);
    if (!g) return;
    await db.goals.update(id, {
      saved: storedAmount(fromCents(Math.max(0, toCents(g.saved) + toCents(delta)))),
      updated_at: now(),
      dirty: 1,
    });
  });
}

export async function deleteGoal(db: AccountDb, id: string) {
  const t = now();
  await db.goals.update(id, { deleted_at: t, updated_at: t, dirty: 1 });
}
