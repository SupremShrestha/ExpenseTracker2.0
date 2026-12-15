import "fake-indexeddb/auto";
import Dexie from "dexie";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { currentLimit, saveBudget, stopped } from "../src/database/budgets.ts";
import { saveWallet, addTransfer } from "../src/database/wallets.ts";
import { addExpense, addRecurring, deleteExpense, updateExpense } from "../src/database/writes.ts";
import { previewRecovery, readHistory, recover } from "../src/database/history.ts";
import { today } from "../src/utils/dates.ts";
import { generateRecurring } from "../src/services/recurringLogic.ts";
import { getStatus, startSync, subscribeStatus, syncOnce } from "../src/services/sync/sync.ts";
import { saveOnce } from "../src/hooks/useSave.ts";

async function open(t, user = crypto.randomUUID()) {
    const db = await openAccountDb(user);
    t.after(() => db.close());
    return db;
}

function context(db, userId, fetch, signal = new AbortController().signal) {
    const client = createClient("https://example.invalid", "test", {
        auth: { storageKey: crypto.randomUUID(), persistSession: false, autoRefreshToken: false },
        global: { fetch },
    });
    return { db, userId, client, signal };
}

test("monthly budgets queue until migration and sync by owner and effective month", async t => {
    const first = await open(t);
    const second = await open(t);
    let migrated = false;
    let remote;
    const fetch = async (url, options) => {
        const request = new URL(url);
        if (!request.pathname.endsWith("/monthly_budgets")) return Response.json([]);
        if (!migrated) return Response.json({ code: "PGRST205", message: "Missing budgets" }, { status: 404 });
        if (options.method === "POST") {
            assert.equal(request.searchParams.get("on_conflict"), "user_id,id");
            [remote] = JSON.parse(options.body);
            assert.equal(remote.user_id, "owner");
            assert.equal(remote.id, "2026-12");
            return new Response(null, { status: 201 });
        }
        assert.equal(request.searchParams.get("user_id"), "eq.owner");
        return Response.json(remote ? [remote] : []);
    };
    const source = context(first, "owner", fetch);
    const other = context(second, "owner", fetch);
    await saveBudget(first, "2026-12", { ...stopped, limit_cents: 120000 });
    assert.equal(await syncOnce(source), true);
    assert.equal((await first.budgets.get("2026-12")).dirty, 1);
    migrated = true;
    assert.equal(await syncOnce(source), false);
    assert.equal((await first.budgets.get("2026-12")).dirty, 0);
    await syncOnce(other, true);
    assert.equal(await currentLimit(second, "2027-01"), 120000);
    await saveBudget(second, "2026-12", stopped);
    await syncOnce(other);
    await syncOnce(source);
    assert.equal(await currentLimit(first, "2027-01"), 0);
    assert.equal(await first.budgets.count(), 1);
});

test("history queued before migration syncs and can be reverted on another device", async t => {
    const first = await open(t);
    const second = await open(t);
    const server = new Map();
    let migrated = false;
    const fetch = async (url, options) => {
        const name = new URL(url).pathname.split("/").at(-1);
        if (!migrated && name === "transaction_history")
            return Response.json({ code: "PGRST205", message: "Missing history table" }, { status: 404 });
        const table = server.get(name) ?? new Map();
        server.set(name, table);
        if (options.method === "POST") {
            for (const row of JSON.parse(options.body)) {
                assert.equal(row.user_id, "owner");
                table.set(row.id, row);
            }
            return new Response(null, { status: 201 });
        }
        return Response.json([...table.values()]);
    };
    const source = context(first, "owner", fetch);
    const other = context(second, "owner", fetch);
    const id = await addExpense(first, { amount: 10, note: "Bus" });
    await updateExpense(first, id, { amount: 25 });
    assert.equal(await syncOnce(source), true);
    assert.equal(server.get("expenses").get(id).amount, 25);
    assert.equal((await first.meta.get("history-sync")).value, "unavailable");
    assert.equal(await first.history.where("dirty").equals(1).count(), 1);

    migrated = true;
    assert.equal(await syncOnce(source), false);
    assert.equal(await first.history.where("dirty").equals(1).count(), 0);
    await syncOnce(other, true);
    const [edit] = await readHistory(second);
    assert.equal(edit.before.amountCents, 1000);
    await recover(second, await previewRecovery(second, { kind: "expense", id, revision: edit.id }));
    await syncOnce(other);
    await syncOnce(source, true);
    await syncOnce(source);
    assert.equal((await first.expenses.get(id)).amount, 10);
    assert.deepEqual((await readHistory(first)).map(r => r.action), ["revert", "edit"]);
    assert.equal(server.get("transaction_history").size, 2);
});

test("switching accounts preserves queued legacy and new-account rows separately", async t => {
    const legacy = new Dexie("expense-tracker");
    legacy.version(1).stores({
        expenses: "id, spent_on, category_id, updated_at, dirty",
        categories: "id, updated_at, dirty",
        meta: "key",
    });
    await legacy.meta.put({ key: "user_id", value: "original" });
    await addExpense(legacy, { amount: 42 });
    legacy.close();

    const second = await open(t, "second");
    assert.equal(await second.expenses.count(), 0);
    await addExpense(second, { amount: 7 });
    second.close();
    const first = await open(t, "original");
    const reopened = await open(t, "second");
    assert.deepEqual((await first.expenses.toArray()).map(r => [r.amount, r.dirty]), [[42, 1]]);
    assert.deepEqual((await reopened.expenses.toArray()).map(r => [r.amount, r.dirty]), [[7, 1]]);
});

test("rapid submissions write once and release the lock after failure", async t => {
    const db = await open(t);
    const lock = { current: false };
    const save = () => saveOnce(lock, () => addExpense(db, { amount: 10 }));
    await Promise.all([save(), save(), save()]);
    assert.equal(await db.expenses.count(), 1);
    await assert.rejects(saveOnce(lock, async () => { throw new Error("storage failure"); }));
    await save();
    assert.equal(await db.expenses.count(), 2);
});

const rule = {
    kind: "expense", note: "Rent", amount: 100, category_id: null,
    starts_on: "2024-01-01", day_of_month: 31,
};

test("concurrent tabs generate once, clamp leap day, and respect deleted entries", async t => {
    const db = await open(t, "tabs");
    const other = await open(t, "tabs");
    await addRecurring(db, rule);
    const counts = await Promise.all([db, other].map(d => generateRecurring(d, "2024-03-30")));
    assert.equal(counts[0] + counts[1], 2);
    const rows = await db.expenses.orderBy("spent_on").toArray();
    assert.deepEqual(rows.map(r => r.spent_on), ["2024-01-31", "2024-02-29"]);
    await deleteExpense(db, rows[1].id);
    assert.equal(await generateRecurring(other, "2024-03-31"), 1);
    assert.ok((await db.expenses.get(rows[1].id)).deleted_at);
});

test("a backdated income rule from another device fills only missing months", async t => {
    const db = await open(t);
    await addRecurring(db, { ...rule, kind: "income", starts_on: "2024-03-01" });
    assert.equal(await generateRecurring(db, "2024-04-30"), 2);
    await db.recurring.toCollection().modify({ starts_on: "2024-01-01", amount: 70 });
    assert.equal(await generateRecurring(db, "2024-04-30"), 2);
    const rows = await db.income.orderBy("received_on").toArray();
    assert.deepEqual(rows.map(r => r.amount), [70, 70, 100, 100]);
});

test("aborted upload stays dirty and a retry is scoped to the same owner", async t => {
    const db = await open(t, "retry");
    await addExpense(db, { amount: 10 });
    const controller = new AbortController();
    const uploads = [];
    const fetch = async (url, options) => {
        if (options.method === "POST") {
            uploads.push(JSON.parse(options.body)[0]);
            controller.abort();
            return new Response(null, { status: 201 });
        }
        return Response.json([]);
    };
    await assert.rejects(syncOnce(context(db, "retry", fetch, controller.signal)), { name: "AbortError" });
    assert.equal((await db.expenses.toArray())[0].dirty, 1);
    await syncOnce(context(db, "retry", fetch));
    assert.equal(uploads.length, 2);
    assert.equal(uploads[0].id, uploads[1].id);
    assert.equal(uploads[1].user_id, "retry");
    assert.equal((await db.expenses.toArray())[0].dirty, 0);
});

test("a change made while uploading is queued even with the same millisecond timestamp", async t => {
    const db = await open(t, "edit");
    await addExpense(db, { amount: 10 });
    await syncOnce(context(db, "edit", async (url, options) => {
        if (options.method === "POST") {
            const [row] = JSON.parse(options.body);
            await db.expenses.update(row.id, { amount: 20 });
            return new Response(null, { status: 201 });
        }
        return Response.json([]);
    }));
    const [row] = await db.expenses.toArray();
    assert.equal(row.amount, 20);
    assert.equal(row.dirty, 1);
});

test("recurring entries upload in the same sync, only after a successful pull", async t => {
    const db = await open(t, "due");
    const date = today();
    await addRecurring(db, { ...rule, starts_on: date, day_of_month: Number(date.slice(-2)) });
    const uploaded = [];
    let fail = true;
    const fetch = async (url, options) => {
        if (options.method === "POST") {
            uploaded.push(new URL(url).pathname.split("/").pop());
            return new Response(null, { status: 201 });
        }
        if (fail) return Response.json({ message: "offline" }, { status: 400 });
        return Response.json([]);
    };
    await assert.rejects(syncOnce(context(db, "due", fetch)));
    assert.equal(await db.expenses.count(), 0);
    fail = false;
    await syncOnce(context(db, "due", fetch));
    assert.deepEqual(uploaded, ["recurring", "expenses"]);
    assert.equal((await db.expenses.toArray())[0].dirty, 0);
});

test("full reconciliation recovers a late offline upload older than the cursor", async t => {
    const db = await open(t, "late");
    await db.meta.put({ key: "cursor:expenses", value: "2026-12-01T00:00:00Z" });
    const row = {
        id: crypto.randomUUID(), user_id: "late", spent_on: "2026-11-11",
        created_at: "2026-11-11T00:00:00Z", updated_at: "2026-11-11T00:00:00Z",
        amount: 12, category_id: null, note: "", deleted_at: null,
    };
    const sync = context(db, "late", async url => {
        const { pathname, searchParams } = new URL(url);
        const since = searchParams.get("updated_at").slice(4);
        return Response.json(pathname.endsWith("/expenses") && row.updated_at >= since ? [row] : []);
    });
    await syncOnce(sync);
    assert.equal(await db.expenses.count(), 0);
    await syncOnce(sync, true);
    assert.equal((await db.expenses.get(row.id)).amount, 12);
    await syncOnce(sync, true);
    assert.equal(await db.expenses.count(), 1);
});

test("offline edits upload on reconnect and stopped sync ignores later events", { timeout: 3000 }, async t => {
    const db = await open(t, "reconnect");
    const events = Object.assign(new EventTarget(), { setInterval, setTimeout });
    const original = Object.getOwnPropertyDescriptor(navigator, "onLine");
    Object.defineProperty(navigator, "onLine", { writable: true, configurable: true, value: false });
    globalThis.window = events;
    globalThis.document = new EventTarget();
    let uploads = 0;
    const { client } = context(db, "reconnect", async (url, options) => {
        if (options.method === "POST") {
            uploads++;
            return new Response(null, { status: 201 });
        }
        return Response.json([]);
    });
    const stop = startSync(db, "reconnect", client);
    try {
        assert.equal(getStatus(), "offline");
        await addExpense(db, { amount: 12 });
        assert.equal(uploads, 0);
        const done = new Promise(resolve => {
            const unsubscribe = subscribeStatus(() => {
                if (getStatus() !== "syncing") {
                    unsubscribe();
                    resolve(getStatus());
                }
            });
        });
        navigator.onLine = true;
        events.dispatchEvent(new Event("online"));
        assert.equal(await done, "idle");
        assert.equal(uploads, 1);
        assert.equal((await db.expenses.toArray())[0].dirty, 0);
    } finally {
        stop();
        navigator.onLine = false;
        events.dispatchEvent(new Event("offline"));
        delete globalThis.window;
        delete globalThis.document;
        if (original) Object.defineProperty(navigator, "onLine", original);
        else delete navigator.onLine;
    }
    assert.equal(getStatus(), "idle");
});

test("upgrading a v3 account preserves pending recurring expenses and their IDs", async t => {
    const user = crypto.randomUUID();
    const legacy = new Dexie(`expense-tracker:${user}`);
    legacy.version(3).stores({
        expenses: "id, spent_on, category_id, updated_at, dirty",
        categories: "id, updated_at, dirty",
        recurring: "id, category_id, updated_at, dirty",
        income: "id, received_on, updated_at, dirty",
        goals: "id, updated_at, dirty",
        meta: "key",
    });
    const rule = {
        id: crypto.randomUUID(), dirty: 1, amount: 35, category_id: null,
        day_of_month: 31, starts_on: "2024-01-31", note: "Internet",
    };
    await legacy.table("recurring").add(rule);
    legacy.close();

    const db = await open(t, user);
    assert.equal(db.verno, 11);
    assert.deepEqual(await db.recurring.toArray(), [{ ...rule, kind: "expense" }]);
});

test("pre-migration sync uploads Main entries and retries queued wallets after migration", async t => {
    const db = await open(t);
    const cash = await saveWallet(db, "Cash", 200);
    await addExpense(db, { amount: 1 });
    await addExpense(db, { amount: 2, wallet_id: cash });
    await addTransfer(db, {
        from_wallet_id: null, to_wallet_id: cash, amount_cents: 69, transferred_on: today(),
    });
    let migrated = false;
    const uploads = [];
    const sync = context(db, "owner", async (url, options) => {
        const table = new URL(url).pathname.split("/").pop();
        if (!migrated && table === "wallets")
            return Response.json({ code: "PGRST205", message: "Missing wallets" }, { status: 404 });
        if (options.method === "POST") {
            for (const row of JSON.parse(options.body)) uploads.push({ table, row });
            return new Response(null, { status: 201 });
        }
        return Response.json([]);
    });
    assert.equal(await syncOnce(sync), true);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].row.amount, 1);
    assert.ok(!("wallet_id" in uploads[0].row));
    assert.equal(await db.expenses.where("dirty").equals(1).count(), 1);
    migrated = true;
    assert.equal(await syncOnce(sync), false);
    assert.deepEqual(uploads.map(u => u.table), ["expenses", "wallets", "transfers", "expenses"]);
    assert.equal(uploads[3].row.wallet_id, cash);
    assert.equal(uploads[1].row.opening_cents, 200);
    assert.equal(uploads[2].row.amount_cents, 69);
    assert.equal(await db.expenses.where("dirty").equals(1).count(), 0);
});

test("missing subscriptions migration leaves payments queued while other data syncs", async t => {
    const { saveSubscription } = await import("../src/database/subscriptions.ts");
    const db = await open(t);
    const id = await saveSubscription(db, {
        name: "Music", amount_cents: 950, interval_months: 12, first_due: "2026-04-14",
        paused: false, wallet_id: null,
    });
    await addExpense(db, { amount: 10 });
    let migrated = false;
    const uploaded = [];
    const sync = context(db, "owner", async (url, options) => {
        const table = new URL(url).pathname.split("/").pop();
        if (table === "subscriptions" && !migrated)
            return Response.json({ code: "PGRST205", message: "missing table" }, { status: 404 });
        if (options.method === "POST") {
            uploaded.push(table);
            return new Response(null, { status: 201 });
        }
        return Response.json([]);
    });
    assert.equal(await syncOnce(sync), true);
    assert.deepEqual(uploaded, ["expenses"]);
    assert.equal((await db.subscriptions.get(id)).dirty, 1);
    migrated = true;
    assert.equal(await syncOnce(sync), false);
    assert.deepEqual(uploaded, ["expenses", "subscriptions"]);
    assert.equal((await db.subscriptions.get(id)).dirty, 0);
});

test("wishlist waits for its migration and links to purchases on another device", async t => {
    const { saveWish, purchaseWish, readWishlist } = await import("../src/database/wishlist.ts");
    const source = await open(t);
    const target = await open(t);
    const id = await saveWish(source, {
        name: "Shoes", price_cents: 8500, saved_cents: 2000, priority: "Essential",
        target_on: null, link: "", note: "", wallet_id: null, photo: "", cooling: false,
    });
    await purchaseWish(source, id, 8000, null, null, today());
    let migrated = false;
    const server = new Map();
    const fetch = async (url, options) => {
        const table = new URL(url).pathname.split("/").pop();
        if (table === "wishlist" && !migrated)
            return Response.json({ code: "PGRST205", message: "missing table" }, { status: 404 });
        if (options.method === "POST") {
            server.set(table, JSON.parse(options.body));
            return new Response(null, { status: 201 });
        }
        return Response.json(server.get(table) ?? []);
    };
    const sync = context(source, "owner", fetch);
    assert.equal(await syncOnce(sync), true);
    assert.equal((await source.wishlist.get(id)).dirty, 1);
    assert.equal(server.get("expenses")[0].amount, 80);
    migrated = true;
    assert.equal(await syncOnce(sync), false);
    assert.equal((await source.wishlist.get(id)).dirty, 0);
    await syncOnce(context(target, "owner", fetch), true);
    const [row] = await readWishlist(target);
    assert.equal(row.item.price_cents, 8500);
    assert.equal(row.payment.amount, 80);
    assert.equal(row.payment.id, id);
});

test("debt sync preserves separate payments while an earlier schema still syncs expenses", async t => {
    const { saveDebt, settleDebt, readDebts } = await import("../src/database/debts.ts");
    const source = await open(t);
    const target = await open(t);
    const id = await saveDebt(source, {
        kind: "borrowed", parent_id: null, person: "Maya", amount_cents: 14000, recorded_on: today(),
        due_on: null, note: "", wallet_id: null, category_id: null, shares: "[]",
    });
    await settleDebt(source, id, "Maya", 4500, today(), null);
    await addExpense(source, { amount: 20 });
    const server = new Map();
    let migrated = false;
    const fetch = async (url, options) => {
        const table = new URL(url).pathname.split("/").pop();
        if (table === "debts" && !migrated)
            return Response.json({ code: "PGRST205", message: "missing table" }, { status: 404 });
        if (options.method === "POST") {
            server.set(table, JSON.parse(options.body));
            return new Response(null, { status: 201 });
        }
        return Response.json(server.get(table) ?? []);
    };
    const sync = context(source, "owner", fetch);
    assert.equal(await syncOnce(sync), true);
    assert.equal(await source.debts.where("dirty").equals(1).count(), 2);
    assert.equal(server.get("expenses")[0].amount, 20);
    migrated = true;
    assert.equal(await syncOnce(sync), false);
    assert.equal(await source.debts.where("dirty").equals(1).count(), 0);
    await syncOnce(context(target, "owner", fetch), true);
    const [row] = await readDebts(target);
    assert.equal(row.outstanding, 9500);
    assert.equal(row.payments.length, 1);
    assert.equal(row.payments[0].parent_id, id);
});
