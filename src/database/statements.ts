import { shiftMonth } from "../utils/format.ts";
import { cashFlows, readDebts, type Debt } from "./debts.ts";
import { readWishlist } from "./wishlist.ts";
import { nextRenewal, readSubscriptions } from "./subscriptions.ts";
import Dexie from "dexie";
import type { AccountDb } from "./schema";
import { readCategories, readRules, readTransactions, type DateRange } from "./queries.ts";
import { readWallets } from "./wallets.ts";
import { dueDate, occurrenceId } from "../services/recurringLogic.ts";
import { toCents } from "../domain/money.ts";
import { spendingByCategory, summarize } from "../domain/transactions.ts";
import { isDate } from "../utils/validation.ts";

export function validRange(range: DateRange) {
    return isDate(range.start) && isDate(range.end) && range.start <= range.end;
}

export type Statement = Awaited<ReturnType<typeof readStatement>>;

// Every figure and label in one export comes from the same read snapshot.
export async function readStatement(db: AccountDb, range: DateRange) {
    if (!validRange(range)) throw new RangeError("Invalid statement dates");
    return db.transaction("r", [db.expenses, db.income, db.transfers, db.wallets, db.categories, db.debts], async () => {
        const [rows, categories, wallets, debts, transfers] = await Promise.all([
            readTransactions(db, range), readCategories(db), readWallets(db), readDebts(db),
            db.transfers.where("transferred_on").between(range.start, range.end, true, true).toArray(),
        ]);
        const names = new Map(categories.map(c => [c.id, c.name]));
        const walletNames = new Map(wallets.map(w => [w.id, w.name]));
        const category = (id: string | null) => names.get(id ?? "") ?? "Uncategorized";
        const wallet = (id: string | null) => walletNames.get(id ?? "") ?? "Main";
        const breakdown = spendingByCategory(rows.filter(r => r.kind === "expense"));
        return {
            ...range, ...summarize(rows),
            categories: [...breakdown].sort((a, b) => b[1] - a[1])
                .map(([id, cents]) => ({ name: category(id), cents })),
            entries: rows.reverse().map(row => ({
                ...row, wallet: row.paidBy ? "Paid by " + row.paidBy : wallet(row.walletId),
                note: row.splitId ? row.note + " (your share)" : row.note,
                category: row.kind === "income" ? "Income" : category(row.categoryId),
            })),
            cash: cashFlows(debts)
                .filter(({ row }) => row.recorded_on >= range.start && row.recorded_on <= range.end)
                .map(({ row, label, change }) => ({
                    id: row.id, date: row.recorded_on, wallet: wallet(row.wallet_id),
                    name: row.person || row.note, label, change,
                })).sort((a, b) => a.date.localeCompare(b.date)),
            transfers: transfers.filter(r => !r.deleted_at).map(r => ({
                id: r.id, date: r.transferred_on, from: wallet(r.from_wallet_id),
                to: wallet(r.to_wallet_id), amountCents: r.amount_cents,
            })),
        };
    });
}

export async function readSchedule(db: AccountDb, month: string, today: string) {
    if (month < today.slice(0, 7)) return [];
    const start = month === today.slice(0, 7) ? today : month + "-01";
    return readScheduleRange(db, { start, end: dueDate(month, 31) });
}

export async function readScheduleRange(db: AccountDb, { start, end }: DateRange) {
    const [debts, wishes] = await Promise.all([readDebts(db), readWishlist(db, { start, end })]);
    const cash = await readScheduledCash(db, { start, end }, debts);
    const targets = wishes.flatMap(({ item, payment }) => {
        if (payment || !item.target_on) return [];
        return [{
            id: "wish:" + item.id, date: item.target_on, kind: "expense" as const, source: "wishlist" as const,
            note: item.name, category: "Wishlist target", amountCents: item.price_cents, wallet: "",
        }];
    });
    return [...cash, ...targets].sort((a, b) => a.date.localeCompare(b.date));
}

// Match the generator's stable IDs, including moved and soft-deleted occurrences.
// Calendar, Forecast and purchase previews share these rules across month ends.
export async function readScheduledCash(db: AccountDb, { start, end }: DateRange, debts: Debt[], includeOverdue = false) {
    const [rules, subscriptions] = await Promise.all([readRules(db), readSubscriptions(db)]);
    const months: string[] = [];
    const last = end.slice(0, 7);
    for (let m = start.slice(0, 7); m <= last; m = shiftMonth(m, 1)) {
        months.push(m);
        if (m === last) break;
    }
    const due = months.flatMap(month => rules.map(rule => ({ month, rule, date: dueDate(month, rule.day_of_month) })))
        .filter(({ rule, date }) => date >= start && date <= end && date >= rule.starts_on);
    const repayments = debts.flatMap(({ entry, owedToMe, accounts }) => {
        if (!entry.due_on || entry.due_on > end) return [];
        const overdue = entry.due_on < start;
        if (overdue && (!includeOverdue || owedToMe)) return [];
        const date = overdue ? start : entry.due_on;
        return accounts.flatMap((p, i) => p.remaining > 0 ? [{
            id: "debt:" + entry.id + ":" + i, date, source: "debt" as const,
            kind: owedToMe ? "income" as const : "expense" as const,
            category: owedToMe ? "Payment expected" : overdue ? "Overdue repayment" : "Repayment due",
            note: p.name, wallet: "", walletId: entry.wallet_id, amountCents: p.remaining,
        }] : []);
    });
    if (!due.length && !subscriptions.length)
        return repayments;
    const ids = await Dexie.waitFor(Promise.all(due.map(({ rule, month }) => occurrenceId(rule.id, month))));
    const [expenses, income, wallets, categories] = await Promise.all([
        db.expenses.bulkGet(ids), db.income.bulkGet(ids), readWallets(db), readCategories(db),
    ]);
    const recurring = due.flatMap(({ rule, date }, i) => {
        if (rule.kind === "income" ? income[i] : expenses[i]) return [];
        const category = rule.kind === "income" ? "Income"
            : categories.find(c => c.id === rule.category_id)?.name ?? "Uncategorized";
        return [{
            id: ids[i], source: "recurring" as const, date, note: rule.note, kind: rule.kind, category, amountCents: toCents(rule.amount),
            walletId: rule.wallet_id ?? null, wallet: wallets.find(w => w.id === rule.wallet_id)?.name ?? "Main",
        }];
    });
    const renewals = subscriptions.filter(s => !s.paused).flatMap(s => months.flatMap(month => {
        const date = nextRenewal(s, month + "-01");
        if (date < start || date > end || !date.startsWith(month)) return [];
        return [{
            id: "subscription:" + s.id, source: "subscription" as const, date, note: s.name, kind: "expense" as const,
            category: "Subscription", amountCents: s.amount_cents,
            walletId: s.wallet_id, wallet: wallets.find(w => w.id === s.wallet_id)?.name ?? "Main",
        }];
    }));
    return [...recurring, ...renewals, ...repayments];
}
