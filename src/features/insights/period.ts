import type { Spending, Transaction } from "../../domain/transactions";
import { spendingByCategory, summarize } from "../../domain/transactions.ts";
import { shiftMonth } from "../../utils/format.ts";

const pad = (n: number) => String(n).padStart(2, "0");

export function daysInMonth(month: string) {
    const [year, number] = month.split("-").map(Number);
    return new Date(year, number, 0).getDate();
}

export function monthRange(month: string) {
    return { start: month + "-01", end: month + "-" + daysInMonth(month) };
}

export function weekRange(date: string) {
    const d = new Date(date + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    const start = d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 6);
    return { start, end: d.toISOString().slice(0, 10) };
}

export function monthDays(month: string) {
    return Array.from({ length: daysInMonth(month) }, (_, i) => month + "-" + pad(i + 1));
}

function dailySpending(expenses: Spending[], length: number) {
    const days = Array<number>(length).fill(0);
    for (const row of expenses) {
        const i = Number(row.date.slice(-2)) - 1;
        if (i >= 0 && i < length) days[i] += row.amountCents;
    }
    return days;
}

// Compare full closed months. For an open month compare the same elapsed
// dates and stop at the previous month's last day if it was shorter.
export function monthStats(month: string, today: string, rows: Transaction[], previous: Spending[]) {
    const current = today.slice(0, 7);
    const days = daysInMonth(month);
    const elapsed = month === current ? Number(today.slice(-2)) : month < current ? days : 0;
    const priorMonth = shiftMonth(month, -1);
    const priorDays = daysInMonth(priorMonth);
    const compared = month < current ? priorDays : Math.min(priorDays, elapsed);
    const through = month + "-" + pad(elapsed);
    const priorThrough = priorMonth + "-" + pad(compared);
    const recorded = rows.filter(r => r.date <= through);
    const expenses = recorded.filter(r => r.kind === "expense");
    const before = previous.filter(r => r.date <= priorThrough);
    const totals = summarize(recorded);
    const priorSpent = summarize(before).spentCents;
    const daily = dailySpending(expenses, elapsed);
    const priorDaily = dailySpending(before, compared);
    const priorCategories = spendingByCategory(before);
    const changes = [...spendingByCategory(expenses)].map(([id, amount]) => ({
        id, change: amount - (priorCategories.get(id) ?? 0),
    })).filter(c => c.change > 0).sort((a, b) => b.change - a.change);

    return {
        ...totals, daily, priorDaily, priorSpent, elapsed, compared, days, priorDays,
        noSpend: daily.filter(v => v === 0).length,
        average: elapsed ? Math.round(totals.spentCents / elapsed) : null,
        projected: elapsed && elapsed < days && expenses.length
            ? Math.round(totals.spentCents * days / elapsed) : null,
        change: priorSpent ? Math.round((totals.spentCents - priorSpent) * 100 / priorSpent) : null,
        increase: priorSpent ? changes[0] : undefined,
    };
}
