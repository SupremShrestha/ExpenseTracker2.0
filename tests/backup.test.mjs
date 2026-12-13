import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import {
    addCategory, addExpense, addGoal, addIncome, addRecurring, deleteExpense, updateCategory,
} from "../src/database/writes.ts";
import { exportCsv, importCsv } from "../src/services/backup/csv.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";

async function account(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const date = "2024-02-29";

test("CSV preserves quoted categories, multiline notes and cents across repeated imports", async t => {
    const source = await account(t);
    const target = await account(t);
    const category = "Food, drinks";
    const note = 'Two "large" teas\nand a snack';
    const id = await addCategory(source, category);
    await addExpense(source, { amount: 12.05, spent_on: date, note, category_id: id });
    const { blob, count } = await exportCsv(source);
    assert.equal(count, 1);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await blob.arrayBuffer());
    assert.ok(text.startsWith("\uFEFFdate,amount,category,note\r\n"));
    assert.deepEqual(await importCsv(target, text), { added: 1, dupes: 0, invalid: 0, newCats: 1 });
    assert.deepEqual(await importCsv(target, text), { added: 0, dupes: 1, invalid: 0, newCats: 0 });
    const [row] = await target.expenses.toArray();
    assert.equal(row.amount, 12.05);
    assert.equal(row.spent_on, date);
    assert.equal(row.note, note);
    assert.equal((await target.categories.get(row.category_id)).name, category);
});

test("CSV skips invalid rows without creating their categories and rejects broken files", async t => {
    const db = await account(t);
    const csv = "date,amount,category\n2023-02-29,10,Bad\n2024-03-01,5oops,Bad\n2024-03-02,5,Bus";
    assert.deepEqual(await importCsv(db, csv), { added: 1, dupes: 0, invalid: 2, newCats: 1 });
    await assert.rejects(importCsv(db, csv + '\n"'), /unclosed quote/);
    await assert.rejects(importCsv(db, "day,amount\n2024-03-02,5"), /header/);
    assert.equal(await db.expenses.count(), 1);
    assert.equal(await db.categories.count(), 1);
});

test("JSON restores all five record types and their links, excluding local state and deleted rows", async t => {
    const source = await account(t);
    const target = await account(t);
    const id = await addCategory(source, "Travel");
    await updateCategory(source, id, { budget: 300 });
    await addExpense(source, { amount: 20 });
    await deleteExpense(source, (await source.expenses.toArray())[0].id);
    await addExpense(source, { amount: 15, category_id: id, spent_on: date });
    await addIncome(source, { amount: 500, received_on: date, note: "Salary" });
    await addGoal(source, { name: "Trip", target: 1200, saved: 100, deadline: null });
    await addRecurring(source, {
        kind: "income", amount: 80, day_of_month: 31, starts_on: date, category_id: null, note: "Rent",
    });
    await source.meta.put({ key: "last_sync", value: "local" });
    assert.equal((await exportCsv(source)).count, 1);
    const { blob, count } = await exportJson(source);
    assert.equal(count, 5);
    const text = await blob.text();
    const backup = JSON.parse(text);
    assert.equal(backup.version, 1);
    assert.equal(backup.meta, undefined);
    assert.deepEqual(await importJson(target, text), { added: 5, updated: 0, current: 0, invalid: 0 });
    for (const key of ["categories", "expenses", "income", "goals", "recurring"]) {
        const [row] = backup[key];
        assert.equal(row.dirty, undefined);
        assert.deepEqual(await target.table(key).toArray(), [{ ...row, dirty: 1 }]);
    }
    assert.equal(backup.expenses[0].category_id, id);
    assert.equal(backup.categories[0].budget, 300);
    assert.equal((await importJson(target, text)).current, 5);
});

test("JSON merges by update time and skips invalid records", async t => {
    const db = await account(t);
    const id = await addCategory(db, "Local");
    const row = await db.categories.get(id);
    const restore = updated_at => importJson(db, JSON.stringify({
        app: "expense-tracker", version: 1,
        categories: [{ ...row, name: "Backup", updated_at }, { ...row, id: "bad" }],
    }));
    assert.equal((await restore("2000-01-01T00:00:00Z")).current, 1);
    assert.equal((await db.categories.get(id)).name, "Local");
    assert.deepEqual(await restore("2100-01-01T00:00:00Z"), {
        added: 0, updated: 1, current: 0, invalid: 1,
    });
    assert.equal((await db.categories.get(id)).name, "Backup");
    await assert.rejects(importJson(db, "{"), /valid JSON/);
    await assert.rejects(importJson(db, '{"app":"expense-tracker","version":2}'), /backup file/);
});
