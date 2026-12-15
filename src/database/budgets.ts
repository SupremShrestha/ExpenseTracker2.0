import type { AccountDb, Budget } from "./schema";
import type { Spending } from "../domain/transactions";
import { MAX_CENTS } from "../domain/money.ts";
import { isDate } from "../utils/validation.ts";
import { shiftMonth } from "../utils/format.ts";
import { monthRange, monthStats } from "../domain/period.ts";
import { readExpenses } from "./queries.ts";
import { readScheduledCash } from "./statements.ts";

export type BudgetSettings = Pick<Budget, "limit_cents" | "rollover" | "reduce_percent" | "free_days">;

export function validBudget(row: BudgetSettings & { id: string }) {
    return typeof row.id === "string" && isDate(row.id + "-01")
        && Number.isSafeInteger(row.limit_cents) && row.limit_cents >= 0 && row.limit_cents <= MAX_CENTS
        && typeof row.rollover === "boolean"
        && Number.isInteger(row.reduce_percent) && row.reduce_percent >= 0 && row.reduce_percent <= 100
        && Number.isInteger(row.free_days) && row.free_days >= 0 && row.free_days <= 31
        && (row.limit_cents > 0 || (!row.rollover && !row.reduce_percent && !row.free_days));
}

// A zero limit ends the previous rule. Keep it in backups so a restore
// never silently resumes a stopped budget.
export const stopped: BudgetSettings = { limit_cents: 0, rollover: false, reduce_percent: 0, free_days: 0 };

export function saveBudget(db: AccountDb, month: string, settings: BudgetSettings) {
    const { limit_cents, rollover, reduce_percent, free_days } = settings;
    const rule = { id: month, limit_cents, rollover, reduce_percent, free_days };
    if (!validBudget(rule)) throw new RangeError("Invalid monthly budget");
    return db.transaction("rw", db.budgets, async () => {
        const previous = await db.budgets.get(month);
        const at = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updated_at) + 1 : 0)).toISOString();
        await db.budgets.put({ ...rule, created_at: previous?.created_at ?? at, updated_at: at, deleted_at: null, dirty: 1 });
    });
}

async function rulesThrough(db: AccountDb, month: string) {
    return db.budgets.where(":id").belowOrEqual(month).reverse()
        .filter(row => !row.deleted_at && validBudget(row)).toArray();
}

function active(rules: Budget[], month: string) {
    const rule = rules.find(r => r.id <= month);
    return rule?.limit_cents ? rule : undefined;
}

// Carry only unspent base funds from a closed month. A carry never earns
// another carry, and overspending never creates a negative allowance.
function carryIn(rules: Budget[], month: string, priorSpent: number) {
    const base = active(rules, shiftMonth(month, -1))?.limit_cents ?? 0;
    return Math.max(0, base - priorSpent);
}

// The notification bell already reads this month's spending.
export async function currentLimit(db: AccountDb, month: string) {
    const rules = await rulesThrough(db, month);
    const plan = active(rules, month);
    if (!plan?.rollover) return plan?.limit_cents ?? 0;
    const last = await readExpenses(db, shiftMonth(month, -1));
    return plan.limit_cents + carryIn(rules, month, last.reduce((n, r) => n + r.amountCents, 0));
}

function analyze(month: string, today: string, rules: Budget[], rows: Spending[], previous: Spending[],
    schedule: Awaited<ReturnType<typeof readScheduledCash>>) {
    const plan = active(rules, month);
    const current = today.slice(0, 7);
    const stats = monthStats(month, today, rows, previous);
    const { spentCents: spent, days, elapsed, noSpend, daily } = stats;
    const prior = previous.reduce((n, r) => n + r.amountCents, 0);
    const carry = plan?.rollover && month <= current ? carryIn(rules, month, prior) : 0;
    const limit = (plan?.limit_cents ?? 0) + carry;
    const remaining = limit - spent;
    const booked = rows.reduce((n, r) => n + (r.date > today ? r.amountCents : 0), 0);
    const recurring = schedule.reduce((n, r) => n + (r.kind === "expense" && r.source === "recurring" ? r.amountCents : 0), 0);
    const renewals = schedule.reduce((n, r) => n + (r.source === "subscription" ? r.amountCents : 0), 0);
    const upcoming = booked + recurring + renewals;
    const daysLeft = month > current ? days : month === current ? days - elapsed + 1 : 0;
    const available = Math.max(0, remaining - upcoming);
    const allowance = daysLeft ? Math.floor(available / daysLeft) : null;
    // Scheduled spending sets a floor. Adding it to the observed pace
    // would count some regular payments twice.
    const projection = Math.max(spent + upcoming, stats.projected ?? spent);
    const target = plan?.reduce_percent && prior > 0 && month <= current
        ? Math.floor(prior * (100 - plan.reduce_percent) / 100) : null;
    const goal = Math.min(plan?.free_days ?? 0, days);
    return { month, plan, carry, limit, spent, remaining, upcoming, booked, recurring, renewals, available, daysLeft, allowance,
        projection, prior, target, goal, days, noSpend, daily };
}

export type BudgetMonth = ReturnType<typeof analyze>;

// Fetch the comparison window and its preceding month in one indexed read.
// The Home shortcut only needs the current month and its predecessor.
export function readBudget(db: AccountDb, month: string, today: string, history = false) {
    return db.transaction("r", [db.budgets, db.expenses, db.debts, db.income, db.recurring,
        db.wallets, db.categories, db.subscriptions], async () => {
        const rules = await rulesThrough(db, month);
        const plan = active(rules, month);
        if (!history && !plan) return [];
        const count = history ? 6 : 1;
        const { start, end } = monthRange(month);
        const expenses = await readExpenses(db, { start: shiftMonth(month, -count) + "-01", end });
        const byMonth = new Map<string, Spending[]>();
        for (const row of expenses) {
            const key = row.date.slice(0, 7);
            if (!byMonth.has(key)) byMonth.set(key, []);
            byMonth.get(key)!.push(row);
        }
        const schedule = plan && end >= today
            ? await readScheduledCash(db, { start: today > start ? today : start, end }, []) : [];
        return Array.from({ length: count }, (_, i) => {
            const key = shiftMonth(month, -i);
            return analyze(key, today, rules, byMonth.get(key) ?? [], byMonth.get(shiftMonth(key, -1)) ?? [],
                i === 0 ? schedule : []);
        });
    });
}
