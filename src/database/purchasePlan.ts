import type { AccountDb } from "./schema";
import { readExpenses, readGoals, readTransactions } from "./queries.ts";
import { readBalances } from "./wallets.ts";
import { readWishlist } from "./wishlist.ts";
import { readSchedule } from "./statements.ts";
import { shiftMonth } from "../utils/format.ts";
import { toCents } from "../domain/money.ts";
import { summarize } from "../domain/transactions.ts";

const addDays = (date: string, days: number) =>
    new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);

// The preview considers balances through today, then 30 days of bills.
// Future income and optional wishlist targets are not commitments.
export async function readPurchasePlan(db: AccountDb, id: string, today: string) {
    const month = today.slice(0, 7);
    const end = addDays(today, 29);
    const months = [month, shiftMonth(month, 1), shiftMonth(month, 2)].filter(m => m <= end.slice(0, 7));
    const [{ balances }, history, future, scheduled, goals, wishes] = await Promise.all([
        readBalances(db, today),
        readTransactions(db, { start: shiftMonth(month, -3) + "-01", end: addDays(month + "-01", -1) }),
        readExpenses(db, { start: addDays(today, 1), end }),
        Promise.all(months.map(m => readSchedule(db, m, today))),
        readGoals(db), readWishlist(db),
    ]);
    const bills = scheduled.flat().filter(row =>
        row.kind === "expense" && row.source !== "wishlist" && row.date <= end);
    const commitments = bills.reduce((sum, row) => sum + row.amountCents, summarize(future).spentCents);
    const reserved = goals.reduce((sum, g) => sum + toCents(g.saved), 0)
        + wishes.reduce((sum, w) => sum + (!w.payment && w.item.id !== id ? w.item.saved_cents : 0), 0);
    return {
        balances, commitments, reserved, end,
        total: [...balances.values()].reduce((sum, n) => sum + n, 0),
        average: Math.round(summarize(history).netCents / 3),
    };
}

export function forecast(price: number, saved: number, average: number, today: string, target: string | null) {
    const remaining = Math.max(0, price - saved);
    const months = remaining === 0 ? 0 : average > 0 ? Math.ceil(remaining / average) : null;
    // Count monthly contributions starting today and strictly before the deadline.
    let required: number | null = null;
    if (target && target > today && remaining > 0) {
        const index = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
        const slots = index(target) - index(today) + Number(target.slice(-2) > today.slice(-2));
        required = Math.ceil(remaining / slots);
    }
    return { months, required, remaining };
}
