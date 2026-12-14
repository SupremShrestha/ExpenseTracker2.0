import type { AccountDb } from "./schema";
import { readTransactions } from "./queries.ts";
import { readCashFlow } from "./cashFlow.ts";
import { shiftMonth } from "../utils/format.ts";
import { addDays } from "../utils/dates.ts";
import { summarize } from "../domain/transactions.ts";

export async function readPurchasePlan(db: AccountDb, id: string, today: string) {
    const month = today.slice(0, 7);
    const [plan, history] = await Promise.all([
        readCashFlow(db, today, 30, id),
        readTransactions(db, { start: shiftMonth(month, -3) + "-01", end: addDays(month + "-01", -1) }),
    ]);
    return {
        balances: new Map(plan.wallets.map(w => [w.id, w.opening])),
        commitments: plan.commitments, reserved: plan.reserved, end: plan.end, total: plan.total,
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
