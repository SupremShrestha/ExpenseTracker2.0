import { liveQuery, type Table } from 'dexie';
import type { SupabaseClient } from '@supabase/supabase-js';
import { syncPages } from './syncPages.ts';
import type { AccountDb } from './db';
import { generateRecurring } from './recurringLogic.ts';

// ---------- status (read by the UI) ----------
type Status = 'idle' | 'syncing' | 'offline' | 'error';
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
        name: 'categories',
        table: db.categories as unknown as Table<any, string>,
        cols: ['id', 'name', 'color', 'budget', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'recurring',
        table: db.recurring as unknown as Table<any, string>,
        cols: ['id', 'kind', 'category_id', 'amount', 'note', 'day_of_month', 'starts_on',
            'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'income',
        table: db.income as unknown as Table<any, string>,
        cols: ['id', 'amount', 'note', 'received_on', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'goals',
        table: db.goals as unknown as Table<any, string>,
        cols: ['id', 'name', 'target', 'saved', 'deadline', 'created_at', 'updated_at', 'deleted_at'],
    },
    {
        name: 'expenses',
        table: db.expenses as unknown as Table<any, string>,
        cols: ['id', 'category_id', 'amount', 'note', 'spent_on',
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
async function push({ db, client, userId, signal }: SyncContext, t: Cfg) {
    signal.throwIfAborted();
    const dirty = await t.table.where('dirty').equals(1).toArray();
    for (let i = 0; i < dirty.length; i += 200) {
        const chunk = dirty.slice(i, i + 200);
        signal.throwIfAborted();
        const payload = chunk.map((r) => ({
            ...Object.fromEntries(t.cols.map((c) => [c, r[c] ?? null])),
            user_id: userId,
        }));
        const { error } = await client.from(t.name).upsert(payload, { onConflict: 'id' }).abortSignal(signal);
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
        await db.transaction('rw', t.table, db.meta, async () => {
            const local = await t.table.bulkGet(data.map(row => row.id));
            const updates = [];
            for (const [i, row] of data.entries()) {
                const current = local[i];
                if (current?.dirty) continue;
                if (current && t.cols.every(col => current[col] === row[col])) continue;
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

export async function syncOnce(context: SyncContext, full = false) {
    const tables = tablesFor(context.db);
    for (const t of tables) await push(context, t);
    for (const t of tables) await pull(context, t, full);
    context.signal.throwIfAborted();
    // Generate only after a successful pull. Send new entries before reporting success.
    if (await generateRecurring(context.db)) {
        for (const t of tables) {
            if (t.name === 'income' || t.name === 'expenses') await push(context, t);
        }
    }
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
            do {
                again = false;
                const full = fullPull;
                fullPull = false;
                await syncOnce(context, full);
                controller.signal.throwIfAborted();
            } while (again && navigator.onLine);
            setStatus(navigator.onLine ? 'idle' : 'offline');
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
