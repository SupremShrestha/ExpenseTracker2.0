import type { AccountDb, Subscription } from "./schema";
import { MAX_CENTS } from "../domain/money.ts";
import { isDate } from "../utils/validation.ts";
import { dueDate } from "../services/recurringLogic.ts";
import { shiftMonth } from "../utils/format.ts";

type Details = Pick<Subscription, "name" | "amount_cents" | "interval_months" | "first_due" | "wallet_id" | "paused">;

export function validSubscription(s: Details) {
    return typeof s.name === "string" && s.name.trim().length > 0 && s.name.length <= 80
        && Number.isSafeInteger(s.amount_cents) && s.amount_cents > 0 && s.amount_cents <= MAX_CENTS
        && [1, 3, 12].includes(s.interval_months) && typeof s.paused === "boolean"
        && isDate(s.first_due) && s.first_due >= "1000-01-01";
}

export function readSubscriptions(db: AccountDb) {
    return db.subscriptions.filter(s => !s.deleted_at).toArray();
}

export function saveSubscription(db: AccountDb, input: Details, id?: string) {
    return db.transaction("rw", db.subscriptions, db.wallets, async () => {
        if (!validSubscription(input)) throw new Error("Check the name, amount and renewal date.");
        if (input.wallet_id !== null) {
            const wallet = await db.wallets.get(input.wallet_id);
            if (!wallet || wallet.deleted_at) throw new Error("Choose an existing wallet.");
        }
        const timestamp = new Date().toISOString();
        const data = { ...input, name: input.name.trim(), dirty: 1 as const, updated_at: timestamp };
        if (id) {
            const current = await db.subscriptions.get(id);
            if (!current || current.deleted_at) throw new Error("This subscription was removed.");
            await db.subscriptions.update(id, data);
            return id;
        }
        return db.subscriptions.add({ ...data, id: crypto.randomUUID(), created_at: timestamp, deleted_at: null });
    });
}

export async function deleteSubscription(db: AccountDb, id: string) {
    const timestamp = new Date().toISOString();
    await db.subscriptions.update(id, { updated_at: timestamp, deleted_at: timestamp, dirty: 1 });
}

// Always anchor to the original day. A February clamp must not move March's bill.
function index(month: string) {
    return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
}

export function nextRenewal(s: Details, today: string) {
    const anchor = s.first_due.slice(0, 7);
    const step = s.interval_months;
    const n = Math.max(0, Math.ceil((index(today) - index(anchor)) / step));
    const date = (i: number) => dueDate(shiftMonth(anchor, i * step), Number(s.first_due.slice(-2)));
    const first = date(n);
    return first >= today ? first : date(n + 1);
}

export function annualCost(rows: Subscription[]) {
    return rows.reduce((sum, s) => sum + (s.paused ? 0 : s.amount_cents * (12 / s.interval_months)), 0);
}
