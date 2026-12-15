import { validBudget } from "../../database/budgets.ts";
import { validRevision } from "../../database/history.ts";
import { validPhoto } from "../../database/receipts.ts";
import { liveQuery, type Table } from 'dexie';
import type { SupabaseClient } from '@supabase/supabase-js';
import { syncPages } from './syncPages.ts';
import type { AccountDb } from "../../database/schema";
import { generateRecurring } from '../recurringLogic.ts';

// ---------- status (read by the UI) ----------
type Status = 'local' | 'idle' | 'syncing' | 'offline' | 'error';
let status: Status = 'idle';
let lastError = '';
const listeners = new Set<() => void>();
function setStatus(s: Status, err = '') {
    status = s;
    lastError = err;
    listeners.forEach((l) => l());
}
export const subscribeStatus = (cb: () => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
};
export const getStatus = () => status;
export const getError = () => lastError;

// ---------- what to sync ----------
// Order matters: categories first, because expenses and recurring rules reference them.
const tablesFor = (db: AccountDb) => [
    {
        name: 'monthly_budgets',
        table: db.budgets as unknown as Table<any, string>,
        cols: ['id', 'limit_cents', 'rollover', 'reduce_percent', 'free_days', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'transaction_history',
        table: db.history as unknown as Table<any, string>,
        cols: ['id', 'transaction_id', 'kind', 'action', 'previous', 'next', 'receipt_change',
            'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'receipts',
        table: db.receipts as unknown as Table<any, string>,
        cols: ['id', 'photo', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'debts',
        table: db.debts as unknown as Table<any, string>,
        cols: ['id', 'kind', 'parent_id', 'person', 'amount_cents', 'recorded_on', 'due_on',
            'note', 'wallet_id', 'category_id', 'shares', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'wishlist',
        table: db.wishlist as unknown as Table<any, string>,
        cols: ['id', 'name', 'price_cents', 'saved_cents', 'priority', 'target_on', 'wallet_id', 'note',
            'link', 'photo', 'price_log', 'position', 'cooling', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'subscriptions',
        table: db.subscriptions as unknown as Table<any, string>,
        cols: ['id', 'name', 'amount_cents', 'interval_months', 'first_due', 'paused', 'wallet_id',
            'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'wallets',
        table: db.wallets as unknown as Table<any, string>,
        cols: ['id', 'name', 'opening_cents', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'transfers',
        table: db.transfers as unknown as Table<any, string>,
        cols: ['id', 'from_wallet_id', 'to_wallet_id', 'amount_cents', 'transferred_on',
            'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'categories',
        table: db.categories as unknown as Table<any, string>,
        cols: ['id', 'name', 'color', 'budget', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'recurring',
        table: db.recurring as unknown as Table<any, string>,
        cols: ['id', 'wallet_id', 'kind', 'category_id', 'amount', 'note', 'day_of_month', 'starts_on',
            'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'income',
        table: db.income as unknown as Table<any, string>,
        cols: ['id', 'wallet_id', 'amount', 'note', 'received_on', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'goals',
        table: db.goals as unknown as Table<any, string>,
        cols: ['id', 'name', 'target', 'saved', 'deadline', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'expenses',
        table: db.expenses as unknown as Table<any, string>,
        cols: ['id', 'wallet_id', 'category_id', 'amount', 'note', 'spent_on',
            'created_at', 'updated_at', 'deleted_at'],
    },
];
type Cfg = ReturnType<typeof tablesFor>[number];
type SyncContext = {
    db: AccountDb;
    userId: string;
    client: SupabaseClient;
    signal: AbortSignal;
};

// ---------- push: local dirty rows -> Supabase ----------
async function push({ db, client, userId, signal }: SyncContext, t: Cfg, legacy: boolean) {
    signal.throwIfAborted();
    const keys = await t.table.where('dirty').equals(1).primaryKeys();
    // Never mark a wallet assignment synced if the remote cannot store it.
    const columns = legacy ? t.cols.filter(col => col !== 'wallet_id') : t.cols;
    const batch = t.name === "receipts" ? 4 : t.name === "wishlist" ? 10 : 200;
    for (let i = 0; i < keys.length; i += batch) {
        const rows = await t.table.bulkGet(keys.slice(i, i + batch));
        const chunk = rows.filter(row => row?.dirty && (!legacy || row.wallet_id == null));
        if (!chunk.length) continue;
        signal.throwIfAborted();
        const payload = chunk.map((r) => ({
            ...Object.fromEntries(columns.map((c) => [c, r[c] ?? null])),
            user_id: userId,
        }));
        const { error } = await client.from(t.name).upsert(payload, { onConflict: t.name === 'monthly_budgets' ? 'user_id,id' : 'id' }).abortSignal(signal);
        signal.throwIfAborted();
        if (error) throw error;

        // Mark clean only if the row wasn't edited again while we were pushing
        await db.transaction('rw', t.table, async () => {
            for (const r of chunk) {
                const cur = await t.table.get(r.id);
                if (cur && t.cols.every((col) => cur[col] === r[col])) {
                    await t.table.update(r.id, { dirty: 0 });
                }
            }
        });
    }
}

// Sync pages replay the latest timestamp, so compare metadata before downloading
// images. Bound memory during a first sync or a large backup restore.
async function pullReceipts({ db, client, userId, signal }: SyncContext,
    page: { id: string; updated_at: string; deleted_at: string | null }[]) {
    for (let i = 0; i < page.length; i += 4) {
        const rows = page.slice(i, i + 4);
        const local = await db.receipts.bulkGet(rows.map(r => r.id));
        const ids = rows.filter((r, j) => {
            const prev = local[j];
            return !prev || (!prev.dirty && (Date.parse(prev.updated_at) !== Date.parse(r.updated_at)
                || !!prev.deleted_at !== !!r.deleted_at));
        }).map(r => r.id);
        if (!ids.length) continue;
        const { data, error } = await client.from("receipts").select("*").eq("user_id", userId)
            .in("id", ids).abortSignal(signal);
        if (error) throw error;
        await db.transaction("rw", db.receipts, async () => {
            for (const row of data) {
                signal.throwIfAborted();
                if (!ids.includes(row.id) || (await db.receipts.get(row.id))?.dirty) continue;
                if (!row.deleted_at && !validPhoto(row.photo)) throw new Error("Invalid receipt photo.");
                await db.receipts.put({ id: row.id, photo: row.deleted_at ? "" : row.photo,
                    created_at: row.created_at, updated_at: row.updated_at, deleted_at: row.deleted_at, dirty: 0 });
            }
        });
    }
}

// ---------- pull: Supabase changes -> local ----------
async function pull({ db, client, userId, signal }: SyncContext, t: Cfg, full: boolean) {
    signal.throwIfAborted();
    const key = `cursor:${t.name}`;
    // Offline edits retain the time they were made, which can precede the
    // last incremental pull even though the server just received them.
    const saved = full ? undefined : await db.meta.get(key);
    const cursor = saved?.value ?? '1970-01-01T00:00:00Z';

    for await (const data of syncPages(client, t.name, cursor, userId, signal)) {
        signal.throwIfAborted();
        if (t.name === "receipts") {
            await pullReceipts({ db, client, userId, signal }, data);
            await db.meta.put({ key, value: data[data.length - 1].updated_at });
            continue;
        }
        await db.transaction('rw', t.table, db.meta, async () => {
            const local = await t.table.bulkGet(data.map(row => row.id));
            const updates = [];
            for (const [i, row] of data.entries()) {
                const current = local[i];
                if (current?.dirty) continue;
                if (current && t.cols.every(col => current[col] === row[col])) continue;
                if (t.name === "transaction_history" && !validRevision(row)) continue;
                if (t.name === "monthly_budgets" && !validBudget(row)) continue;
                const copy = { ...row };
                delete copy.user_id;
                updates.push({ ...copy, dirty: 0 });
            }
            if (updates.length) await t.table.bulkPut(updates);
            signal.throwIfAborted();
            await db.meta.put({ key, value: data[data.length - 1].updated_at });
        });
    }
}

// Probe optional migrations separately. Only a missing table means local-only mode.
async function syncOptional(context: SyncContext, table: Cfg, key: string, full: boolean, enabled = true) {
    const { db } = context;
    if (enabled) {
        try {
            await pull(context, table, full);
        } catch (err) {
            const code = err && typeof err === "object" && "code" in err ? err.code : undefined;
            if (code !== "PGRST205" && code !== "42P01") throw err;
            enabled = false;
        }
    }
    const value = enabled ? "enabled" : "unavailable";
    if ((await db.meta.get(key))?.value !== value) await db.meta.put({ key, value });
    if (enabled) await push(context, table, false);
    return enabled;
}

export async function syncOnce(context: SyncContext, full = false) {
    const { db } = context;
    const [budgets, history, receipts, debts, wishlist, subscriptions, wallets, transfers, ...base] = tablesFor(db);
    const legacy = !await syncOptional(context, wallets, "wallet-sync", full);
    const supportsSubscriptions = await syncOptional(context, subscriptions, "subscription-sync", full, !legacy);
    const tables = legacy ? base : [transfers, ...base];
    for (const t of tables) await push(context, t, legacy);
    for (const t of tables) await pull(context, t, full);
    context.signal.throwIfAborted();
    // Generate only after a successful pull. Send new entries before reporting success.
    if (await generateRecurring(context.db)) {
        for (const t of tables) {
            if (t.name === 'income' || t.name === 'expenses') await push(context, t, legacy);
        }
    }
    // Pull the expenses before showing newly synced purchases.
    const supportsWishlist = await syncOptional(context, wishlist, "wishlist-sync", full, !legacy);
    const supportsDebts = await syncOptional(context, debts, "debt-sync", full, !legacy);
    const supportsReceipts = await syncOptional(context, receipts, "receipt-sync", full, !legacy);
    const supportsHistory = await syncOptional(context, history, "history-sync", full, !legacy);
    const supportsBudgets = await syncOptional(context, budgets, "budget-sync", full, !legacy);
    if (!supportsBudgets && await db.budgets.where("dirty").equals(1).count()) return true;
    if (!supportsHistory && await db.history.where("dirty").equals(1).count()) return true;
    if (!supportsReceipts && await db.receipts.where("dirty").equals(1).count()) return true;
    if (!supportsDebts && await db.debts.where("dirty").equals(1).count()) return true;
    if (!supportsWishlist && await db.wishlist.where("dirty").equals(1).count()) return true;
    if (!supportsSubscriptions && await db.subscriptions.where("dirty").equals(1).count()) return true;
    return legacy && (await db.wallets.where("dirty").equals(1).count() > 0
        || await db.transfers.where("dirty").equals(1).count() > 0
        || await db.wallets.filter(w => !w.deleted_at).count() > 0);
}

let requestSync: (() => void) | undefined;
export function syncNow() {
    requestSync?.();
}

export function startSync(db: AccountDb, userId: string, client: SupabaseClient | null) {
    if (!client) {
        setStatus('offline');
        return;
    }

    const controller = new AbortController();
    const context = { db, userId, client, signal: controller.signal };
    let fullPull = true;
    let running = false;
    let again = false;
    let timer: number | undefined;

    async function run() {
        if (controller.signal.aborted) return;
        if (!navigator.onLine) return setStatus('offline');
        if (running) { again = true; return; }
        running = true;
        setStatus('syncing');
        try {
            let localOnly = false;
            do {
                again = false;
                const full = fullPull;
                fullPull = false;
                localOnly = await syncOnce(context, full);
                controller.signal.throwIfAborted();
            } while (again && navigator.onLine);
            setStatus(!navigator.onLine ? 'offline' : localOnly ? 'local' : 'idle');
        } catch (error) {
            if (controller.signal.aborted) return;
            fullPull = true;
            if (!navigator.onLine) return setStatus('offline');
            const message = error && typeof error === 'object' && 'message' in error
                ? String(error.message) : String(error);
            setStatus('error', message);
        } finally {
            running = false;
        }
    }

    const tables = tablesFor(db);
    const sub = liveQuery(async () => {
        let count = 0;
        for (const t of tables) count += await t.table.where('dirty').equals(1).count();
        return count;
    }).subscribe((count) => {
        clearTimeout(timer);
        if (count > 0) timer = window.setTimeout(run, 800);
    });

    const reconcile = () => {
        fullPull = true;
        run();
    };
    requestSync = reconcile;
    const onVisible = () => { if (document.visibilityState === 'visible') run(); };
    window.addEventListener('online', reconcile);
    window.addEventListener('offline', run);
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(run, 60_000);
    run();

    return () => {
        controller.abort();
        requestSync = undefined;
        sub.unsubscribe();
        clearTimeout(timer);
        clearInterval(interval);
        window.removeEventListener('online', reconcile);
        window.removeEventListener('offline', run);
        document.removeEventListener('visibilitychange', onVisible);
    };
}
