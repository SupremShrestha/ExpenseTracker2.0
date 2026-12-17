import { weekRange } from "../domain/period.ts";
import { summarize, type Transaction } from "../domain/transactions.ts";

export type WidgetTotals = { income: string; expenses: string; net: string; spentPercent: number | null };

export function widgetSpending(date: string, entries: Transaction[], format: (cents: number) => string) {
    const { start } = weekRange(date);
    const month = date.slice(0, 7);
    const throughToday = entries.filter(entry => entry.date <= date);
    const week = throughToday.filter(entry => entry.date >= start);
    const today = week.filter(entry => entry.date === date);
    const daily = Array<number>(7).fill(0);
    for (const entry of week) {
        if (entry.kind !== "expense") continue;
        daily[new Date(entry.date + "T00:00:00Z").getUTCDay()] += entry.amountCents;
    }
    const peak = Math.max(1, ...daily);
    function totals(rows: Transaction[]): WidgetTotals {
        const { incomeCents, spentCents, netCents } = summarize(rows);
        return {
            income: format(incomeCents), expenses: format(spentCents), net: format(netCents),
            // 101 represents any amount over income. No income has no ratio.
            spentPercent: incomeCents === 0 ? null : spentCents > incomeCents ? 101 :
                Math.floor(spentCents * 100 / incomeCents),
        };
    }
    return {
        today: totals(today), week: totals(week),
        month: totals(throughToday.filter(entry => entry.date.startsWith(month))),
        todayCount: today.filter(entry => entry.kind === "expense").length,
        weekBars: daily.map(amount => amount === 0 ? 0 : Math.max(1, Math.round(amount / peak * 100))),
    };
}
