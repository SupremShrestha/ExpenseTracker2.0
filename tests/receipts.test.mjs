import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { parseReceipt } from "../src/features/receipts/parseReceipt.ts";
import { openAccountDb } from "../src/database/schema.ts";
import { receiptIds, validPhoto } from "../src/database/receipts.ts";
import { saveTransaction, deleteTransaction, restoreTransaction } from "../src/database/writes.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";
import { syncOnce } from "../src/services/sync/sync.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const jpeg = payload => "data:image/jpeg;base64," + btoa("\xff\xd8\xff" + payload + "\xff\xd9");
const photo = jpeg("first");
const entry = { kind: "expense", amountCents: 5500, date: "2026-02-24", note: "Cafe",
    categoryId: null, walletId: null };

test("receipt text prefers grand totals over tax, subtotal, tender and change", () => {
    assert.deepEqual(parseReceipt("TAX INVOICE\nHimal Cafe\nDate 24/02/2026\nSubtotal 1200\nVAT 50.75\nGrand Total Rs. 1,250.75\nPaid 1500\nChange 249.25"),
        { merchant: "Himal Cafe", date: "2026-02-24", cents: 125075 });
    assert.equal(parseReceipt("NET AMOUNT\nNPR १,२३,४५६.५०").cents, 12345650);
    assert.equal(parseReceipt("Total Amount: 5.25").cents, 525);
    assert.deepEqual(parseReceipt("Subtotal 56\nTotal items 20\nVAT 15\n2025-02-29\nTotal -50.00"), {});
    assert.deepEqual(parseReceipt("PAN 123456789\nDate 2083-01-01 BS\nChange 250.00"), {});
});

test("invalid receipts roll back the expense and edits preserve or explicitly replace the image", async t => {
    const db = await open(t);
    assert.equal(validPhoto("data:image/svg+xml;base64,ABC"), false);
    assert.equal(validPhoto(jpeg("x".repeat(600000))), false);
    await assert.rejects(saveTransaction(db, { ...entry, receipt: "bad" }), /Invalid receipt/);
    assert.equal(await db.expenses.count(), 0);
    await saveTransaction(db, { ...entry, receipt: photo });
    const [id] = await db.expenses.toCollection().primaryKeys();
    await saveTransaction(db, { ...entry, id, note: "Corrected" });
    assert.equal((await db.receipts.get(id)).photo, photo);
    await saveTransaction(db, { ...entry, id, receipt: jpeg("new") });
    assert.equal((await db.receipts.get(id)).photo, jpeg("new"));
    await saveTransaction(db, { ...entry, id, receipt: null });
    assert.equal((await db.receipts.get(id)).photo, "");
    assert.equal((await receiptIds(db)).size, 0);
    assert.equal(await db.expenses.count(), 1);
});

test("delete clears the photo, undo restores it and JSON backups exclude orphan receipts", async t => {
    const db = await open(t);
    const target = await open(t);
    await saveTransaction(db, { ...entry, receipt: photo });
    const [id] = await receiptIds(db);
    const deleted = await deleteTransaction(db, "expense", id);
    assert.equal((await db.receipts.get(id)).photo, "");
    assert.deepEqual(JSON.parse(await (await exportJson(db)).blob.text()).receipts, []);
    assert.equal(await restoreTransaction(db, deleted), true);
    const backup = JSON.parse(await (await exportJson(db)).blob.text());
    assert.equal(backup.receipts[0].photo, photo);
    assert.equal(backup.receipts[0].dirty, undefined);
    backup.receipts.push({ ...backup.receipts[0], id: crypto.randomUUID() });
    backup.receipts.push({ ...backup.receipts[0], photo: "invalid" });
    assert.deepEqual(await importJson(target, JSON.stringify(backup)), { added: 2, updated: 0, current: 0, invalid: 2 });
    assert.equal((await target.receipts.get(id)).photo, photo);
    assert.deepEqual([...(await receiptIds(target))], [id]);
});

test("receipt sync queues until migration and downloads only changed images for this account", async t => {
    const source = await open(t);
    const target = await open(t);
    await saveTransaction(source, { ...entry, receipt: photo });
    const [id] = await receiptIds(source);
    let migrated = false;
    let downloads = 0;
    const server = new Map();
    const fetch = async (url, options) => {
        const { pathname, searchParams } = new URL(url);
        const table = pathname.split("/").pop();
        if (table === "receipts" && !migrated)
            return Response.json({ code: "PGRST205", message: "missing table" }, { status: 404 });
        if (options.method === "POST") {
            const records = JSON.parse(options.body);
            assert.equal(records[0].user_id, "owner");
            server.set(table, records);
            return new Response(null, { status: 201 });
        }
        assert.equal(searchParams.get("user_id"), "eq.owner");
        const rows = server.get(table) ?? [];
        if (table === "receipts") {
            if (!searchParams.has("id"))
                return Response.json(rows.map(({ id, updated_at, deleted_at }) => ({ id, updated_at, deleted_at })));
            assert.equal(searchParams.get("id"), "in.(" + id + ")");
            downloads++;
        }
        return Response.json(rows);
    };
    const client = createClient("https://example.invalid", "test", {
        auth: { storageKey: crypto.randomUUID(), persistSession: false, autoRefreshToken: false }, global: { fetch },
    });
    const sync = db => syncOnce({ db, client, userId: "owner", signal: new AbortController().signal }, true);
    assert.equal(await sync(source), true);
    assert.equal((await source.receipts.get(id)).dirty, 1);
    assert.equal(server.get("expenses")[0].id, id);
    assert.equal(server.get("expenses")[0].photo, undefined);
    migrated = true;
    assert.equal(await sync(source), false);
    await sync(target);
    assert.equal((await target.receipts.get(id)).photo, photo);
    await sync(target);
    assert.equal(downloads, 1);
    await deleteTransaction(source, "expense", id);
    await sync(source);
    await sync(target);
    assert.equal((await target.receipts.get(id)).photo, "");
    assert.equal((await receiptIds(target)).size, 0);
});
