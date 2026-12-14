import type { AccountDb, Transfer } from "./schema";
import { cashFlows, readDebts } from "./debts.ts";
import { MAX_CENTS, toCents } from "../domain/money.ts";
import { isDate } from "../utils/validation.ts";

export function readWallets(db: AccountDb) {
    return db.wallets.filter(row => !row.deleted_at).sortBy("name");
}

// Main is represented by null across devices, including records saved before v5.
export function readBalances(db: AccountDb, through?: string) {
    return db.transaction("r", [db.wallets, db.expenses, db.income, db.transfers, db.debts], async () => {
        const balances = new Map<string | null, number>([[null, 0]]);
        const [wallets, expenses, income, transfers, debts] = await Promise.all([
            readWallets(db), db.expenses.toArray(), db.income.toArray(),
            db.transfers.orderBy("transferred_on").toArray(), readDebts(db),
        ]);
        for (const wallet of wallets) balances.set(wallet.id, wallet.opening_cents);
        function change(id: string | null, delta: number) {
            const key = balances.has(id) ? id : null;
            balances.set(key, balances.get(key)! + delta);
        }
        for (const r of expenses) if (!r.deleted_at && (!through || r.spent_on <= through)) change(r.wallet_id ?? null, -toCents(r.amount));
        for (const r of income) if (!r.deleted_at && (!through || r.received_on <= through)) change(r.wallet_id ?? null, toCents(r.amount));
        for (const { row, change: delta } of cashFlows(debts)) {
            if (!through || row.recorded_on <= through) change(row.wallet_id, delta);
        }
        const active = transfers.filter(r => !r.deleted_at && (!through || r.transferred_on <= through)).reverse();
        for (const r of active) {
            change(r.from_wallet_id, -r.amount_cents);
            change(r.to_wallet_id, r.amount_cents);
        }
        return { balances, wallets, transfers: active };
    });
}

export function saveWallet(db: AccountDb, name: string, cents: number, id?: string) {
    const trimmed = name.trim();
    return db.transaction("rw", db.wallets, async () => {
        if (!trimmed || !Number.isSafeInteger(cents) || Math.abs(cents) > MAX_CENTS)
            throw new Error("Enter a name and a valid opening balance.");
        const lower = trimmed.toLowerCase();
        const wallets = await readWallets(db);
        if (lower === "main" || wallets.some(w => w.id !== id && w.name.toLowerCase() === lower))
            throw new Error("Choose a different wallet name.");
        const timestamp = new Date().toISOString();
        const values = { name: trimmed, opening_cents: cents, updated_at: timestamp, dirty: 1 as const };
        if (id) {
            if (!wallets.some(w => w.id === id)) throw new Error("This wallet no longer exists.");
            await db.wallets.update(id, values);
            return id;
        }
        return db.wallets.add({ ...values, id: crypto.randomUUID(), created_at: timestamp, deleted_at: null });
    });
}

export function deleteWallet(db: AccountDb, id: string) {
    return db.transaction("rw", [db.wallets, db.expenses, db.income, db.subscriptions, db.recurring, db.transfers, db.wishlist, db.debts], async () => {
        for (const table of [db.expenses, db.income, db.subscriptions, db.recurring]) {
            if (await table.where("wallet_id").equals(id).and(r => !r.deleted_at).first())
                throw new Error("Move this wallet’s entries, subscriptions and recurring rules before deleting it.");
        }
        if (await db.debts.where("wallet_id").equals(id).and(r => !r.deleted_at).first())
            throw new Error("This wallet has a loan, split bill or repayment in its history.");
        const wishes = await db.wishlist.where("wallet_id").equals(id).and(w => !w.deleted_at).primaryKeys();
        for (const expense of await db.expenses.bulkGet(wishes)) {
            if (!expense || expense.deleted_at) throw new Error("Change the preferred wallet on your wishlist first.");
        }
        if (await db.transfers.filter(r => !r.deleted_at && [r.from_wallet_id, r.to_wallet_id].includes(id)).first())
            throw new Error("This wallet has transfers. Remove them before deleting it.");
        const timestamp = new Date().toISOString();
        await db.wallets.update(id, { deleted_at: timestamp, updated_at: timestamp, dirty: 1 });
    });
}

export function addTransfer(db: AccountDb, data: Pick<Transfer,
    "amount_cents" | "from_wallet_id" | "to_wallet_id" | "transferred_on">) {
    return db.transaction("rw", db.wallets, db.transfers, async () => {
        if (data.from_wallet_id === data.to_wallet_id) throw new Error("Choose two different wallets.");
        if (!isDate(data.transferred_on) || !Number.isSafeInteger(data.amount_cents)
            || data.amount_cents <= 0 || data.amount_cents > MAX_CENTS)
            throw new Error("Enter a valid date and positive amount.");
        for (const id of [data.from_wallet_id, data.to_wallet_id]) {
            if (id === null) continue;
            const wallet = await db.wallets.get(id);
            if (!wallet || wallet.deleted_at) throw new Error("Choose an existing wallet.");
        }
        const timestamp = new Date().toISOString();
        return db.transfers.add({
            ...data, id: crypto.randomUUID(), created_at: timestamp, updated_at: timestamp, deleted_at: null, dirty: 1,
        });
    });
}

export function deleteTransfer(db: AccountDb, id: string) {
    const timestamp = new Date().toISOString();
    return db.transfers.update(id, { deleted_at: timestamp, updated_at: timestamp, dirty: 1 });
}
