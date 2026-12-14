import type { AccountDb, Expense, Income } from "./schema";
import type { Spending, Transaction } from "../domain/transactions";
import { otherShares, ownShare } from "./debts.ts";
import { toCents } from "../domain/money.ts";

function commonFields(row: Expense | Income) {
    return {
        id: row.id, note: row.note, createdAt: row.created_at,
        amountCents: toCents(row.amount), walletId: row.wallet_id ?? null,
    };
}

function asExpense(row: Expense): Spending {
    return {
        ...commonFields(row), kind: "expense", date: row.spent_on, categoryId: row.category_id,
    };
}

function asIncome(row: Income): Transaction {
    return {
        ...commonFields(row), kind: "income", date: row.received_on, categoryId: null,
    };
}

export type DateRange = { start: string; end: string };
type Period = string | DateRange | null;

function bounds(period: Exclude<Period, null>): [string, string] {
    return typeof period === "string"
        ? [period + "-01", period + "-31"]
        : [period.start, period.end];
}

// The spent_on index already orders ties by ID. Read it in bulk, then
// reverse in memory so IndexedDB doesn't need a separate event per row.
export async function readExpenses(db: AccountDb, period: Period) {
    const query = period === null
        ? db.expenses.orderBy('spent_on')
        : db.expenses.where('spent_on').between(...bounds(period), true, true);
    const splitQuery = period === null ? db.debts.where("kind").equals("split")
        : db.debts.where("recorded_on").between(...bounds(period), true, true);
    const [rows, bills] = await Promise.all([
        query.toArray(), splitQuery.and(r => !r.deleted_at && r.kind === "split").toArray(),
    ]);
    const expenses = rows.filter(row => !row.deleted_at).reverse().map(asExpense);
    for (const bill of bills) {
        expenses.push({
            kind: "expense", id: "split:" + bill.id, splitId: bill.id, paidBy: bill.person,
            note: bill.note, createdAt: bill.created_at, date: bill.recorded_on,
            amountCents: ownShare(bill.amount_cents, otherShares(bill)),
            categoryId: bill.category_id, walletId: bill.wallet_id,
        });
    }
    return bills.length ? expenses.sort((a, b) => b.date.localeCompare(a.date)) : expenses;
}

export function readCategories(db: AccountDb) {
    return db.categories.filter(c => !c.deleted_at).sortBy('name');
}

export function readGoals(db: AccountDb) {
    return db.goals.filter(g => !g.deleted_at).sortBy('created_at');
}

export function readRules(db: AccountDb) {
    return db.recurring.filter(r => !r.deleted_at).sortBy('day_of_month');
}

export async function readIncome(db: AccountDb, period: Period) {
    const query = period === null
        ? db.income.orderBy('received_on')
        : db.income.where('received_on').between(...bounds(period), true, true);
    const rows = await query.toArray();
    return rows.filter(row => !row.deleted_at).reverse().map(asIncome);
}

// Read both indexes in a single snapshot. Sort same-day payments by creation
// time, keeping the stable index order when two entries share a timestamp.
export function readTransactions(db: AccountDb, period: Period) {
    return db.transaction("r", db.expenses, db.income, db.debts, async () => {
        const [expenses, income] = await Promise.all([readExpenses(db, period), readIncome(db, period)]);
        return [...expenses, ...income].sort((a, b) => {
            if (a.date !== b.date) return a.date > b.date ? -1 : 1;
            return Date.parse(b.createdAt) - Date.parse(a.createdAt);
        });
    });
}

export async function readYearExpenses(db: AccountDb, year: number) {
    return (await readExpenses(db, { start: year + "-01-01", end: year + "-12-31" })).reverse();
}

export async function readFrequentCategories(db: AccountDb) {
    const recent = await db.expenses.orderBy('spent_on').reverse()
        .filter(row => !row.deleted_at && row.category_id !== null)
        .limit(300).toArray();
    const counts = new Map<string, number>();
    for (const { category_id: id } of recent) {
        if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
