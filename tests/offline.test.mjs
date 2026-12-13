import "fake-indexeddb/auto";
import Dexie from "dexie";
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import test from "node:test";
import {
    openAccountDb, addExpense, addRecurring, deleteExpense, today,
} from "../src/db.ts";
import { generateRecurring } from "../src/recurringLogic.ts";
import { getStatus, startSync, subscribeStatus, syncOnce } from "../src/sync.ts";
import { saveOnce } from "../src/useSave.ts";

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
