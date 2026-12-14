import { addDays } from "../utils/dates.ts";

export type Horizon = 7 | 30 | 90;
type WalletId = string | null;
export type Movement = { date: string; walletId: WalletId } & (
    | { kind: "payment"; title: string; source: string; change: number }
    | { kind: "transfer"; to: WalletId; amountCents: number }
);

export function projectCash(today: string, days: Horizon, balances: Map<WalletId, number>,
    names: Map<string, string>, movements: Movement[], reserved: number) {
    const wallets = new Map([...balances].map(([id, opening]) => [id, {
        id, name: names.get(id ?? "") ?? "Main", opening, closing: opening, low: opening, lowDate: today,
    }]));
    const wallet = (id: WalletId) => wallets.get(id) ?? wallets.get(null)!;
    const total = [...balances.values()].reduce((sum, value) => sum + value, 0);
    const timeline = Array.from({ length: days }, (_, i) => ({
        date: addDays(today, i), balance: 0, events: [] as Movement[],
    }));
    const byDate = new Map(timeline.map(day => [day.date, day]));
    for (const movement of movements) byDate.get(movement.date)?.events.push(movement);

    let incoming = 0, commitments = 0;
    for (const day of timeline) {
        for (const event of day.events) {
            const account = wallet(event.walletId);
            if (event.kind === "transfer") {
                account.closing -= event.amountCents;
                wallet(event.to).closing += event.amountCents;
            } else {
                account.closing += event.change;
                if (event.change > 0) incoming += event.change;
                else commitments -= event.change;
            }
        }
        day.balance = total + incoming - commitments;
        // Use closing balances so the order of same-day entries cannot create a false low.
        for (const account of wallets.values()) {
            if (account.closing < account.low) {
                account.low = account.closing;
                account.lowDate = day.date;
            }
        }
    }
    // The daily allowance never depends on an expected payment arriving.
    const available = total - commitments - reserved;
    return {
        today, days, end: timeline.at(-1)!.date, timeline, total, incoming, commitments,
        reserved, available, daily: Math.max(0, Math.floor(available / days)),
        closing: total + incoming - commitments, wallets: [...wallets.values()],
    };
}

export type Projection = ReturnType<typeof projectCash>;

export function simulateSpending(plan: Projection, daily: number) {
    const points = plan.timeline.map(({ date, balance }, i) => ({ date, balance: balance - daily * (i + 1) }));
    return {
        points, closing: points.at(-1)!.balance,
        low: points.reduce((a, b) => a.balance <= b.balance ? a : b),
        shortfall: points.find(p => p.balance < 0)?.date,
        belowSavings: points.find(p => p.balance < plan.reserved)?.date,
    };
}
