import { currentLimit } from "../../database/budgets.ts";
import type { AccountDb } from "../../database/schema";
import { readCategories, readExpenses } from "../../database/queries.ts";
import { readSchedule } from "../../database/statements.ts";
import { toCents } from "../../domain/money.ts";
import { spendingByCategory } from "../../domain/transactions.ts";

export type Alert = {
    id: string;
    title: string;
    amount: number;
    limit?: number;
    due?: string;
    label: string;
};

export async function readAlerts(db: AccountDb, today: string) {
    const month = today.slice(0, 7);
    const [overall, categories, expenses] = await Promise.all([
        currentLimit(db, month),
        readCategories(db), readExpenses(db, { start: month + "-01", end: today }),
    ]);
    const spent = spendingByCategory(expenses);
    const alerts: Alert[] = [];
    const budgets = categories.map(c => ({
        id: c.id, name: c.name, limit: toCents(c.budget ?? 0), amount: spent.get(c.id) ?? 0,
    }));
    if (overall) budgets.unshift({ id: "overall", name: "Monthly budget", limit: overall,
        amount: expenses.reduce((n, row) => n + row.amountCents, 0) });
    for (const { id, name, limit, amount } of budgets) {
        if (!limit || amount * 5 < limit * 4) continue;
        const threshold = amount >= limit ? 100 : 80;
        alerts.push({
            id: `budget:${month}:${id}:${threshold}`,
            title: name, amount, limit, label: threshold + "% of budget reached",
        });
    }

    // Include renewals across month and year boundaries, without DST offsets.
    const until = new Date(Date.parse(today + "T00:00:00Z") + 3 * 86400000).toISOString().slice(0, 10);
    for (const key of new Set([month, until.slice(0, 7)])) {
        for (const row of await readSchedule(db, key, today)) {
            if (row.date > until) continue;
            alerts.push({
                id: `due:${row.date}:${row.id}`, title: row.note || row.category, amount: row.amountCents,
                due: row.date, label: row.source === "recurring"
                    ? row.kind === "income" ? "Expected income" : "Recurring expense"
                    : row.category,
            });
        }
    }
    return alerts;
}

export async function unreadAlerts(db: AccountDb, today: string) {
    const [alerts, keys] = await Promise.all([
        readAlerts(db, today), db.meta.where("key").startsWith("seen:").primaryKeys(),
    ]);
    const seen = new Set(keys);
    return alerts.filter(a => !seen.has("seen:" + a.id));
}

export function markRead(db: AccountDb, alerts: Alert[]) {
    return db.meta.bulkPut(alerts.map(a => ({ key: "seen:" + a.id, value: "1" })));
}

// Claim in a write transaction so two open windows cannot deliver the same alert.
export function claimNotifications(db: AccountDb, alerts: Alert[]) {
    return db.transaction("rw", db.meta, async () => {
        if ((await db.meta.get("device-alerts"))?.value !== "on") return [];
        const keys: string[] = [];
        for (const alert of alerts) {
            const key = "sent:" + alert.id;
            if (await db.meta.get(key) || await db.meta.get("seen:" + alert.id)) continue;
            await db.meta.put({ key, value: "1" });
            keys.push(key);
        }
        return keys;
    });
}
