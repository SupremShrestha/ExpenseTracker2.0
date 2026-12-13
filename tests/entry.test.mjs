import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { addExpense, deleteTransaction, restoreTransaction } from "../src/database/writes.ts";
import { keypadInput, parseEntry, suggestCategory } from "../src/features/transactions/entry.ts";

test("keypad honors caret, selections, decimal precision and database limits", () => {
    assert.deepEqual(keypadInput("", ".", 0, 0), { value: "0.", caret: 2 });
    assert.deepEqual(keypadInput("123", "9", 1, 2), { value: "193", caret: 2 });
    assert.deepEqual(keypadInput("5.35", "erase", 2, 4), { value: "5.", caret: 2 });
    assert.equal(keypadInput("2.45", "3", 4, 4), null);
    assert.equal(keypadInput("2.4", ".", 3, 3), null);
    assert.equal(keypadInput("999999999999", "0", 12, 12), null);
});

test("quick entry validates the complete amount and suggests only unambiguous categories", () => {
    const cats = [{ id: "1", name: "Food" }, { id: "2", name: "Travel" }];
    assert.deepEqual(parseEntry(" 1,250.05  coffee beans "), {
        amount: "1,250.05", cents: 125005, note: "coffee beans",
    });
    assert.ok(Number.isNaN(parseEntry("25abc coffee").cents));
    assert.equal(suggestCategory("Coffee", cats), "1");
    assert.equal(suggestCategory("seafood", cats), "");
    assert.equal(suggestCategory("bus and coffee", cats), "");
    assert.equal(suggestCategory("coffee", [...cats, { id: "3", name: "Coffee" }]), "3");
});

test("undo is scoped to one deletion, including after a sync timestamp round trip", async t => {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    await addExpense(db, { amount: 15.50, note: "Tea" });
    const [row] = await db.expenses.toArray();
    const deletion = await deleteTransaction(db, "expense", row.id);
    assert.equal(await deleteTransaction(db, "expense", row.id), null);
    const remote = deletion.deletedAt.replace("Z", "+00:00");
    await db.expenses.update(row.id, { deleted_at: remote, updated_at: remote, dirty: 0 });
    assert.equal(await restoreTransaction(db, deletion), true);
    const restored = await db.expenses.get(row.id);
    assert.equal(restored.deleted_at, null);
    assert.equal(restored.dirty, 1);
    assert.equal(restored.amount, 15.50);
    assert.ok(Date.parse(restored.updated_at) > Date.parse(deletion.deletedAt));
    assert.equal(await restoreTransaction(db, deletion), false);
    const next = await deleteTransaction(db, "expense", row.id);
    await db.expenses.update(row.id, { updated_at: "2100-01-01T00:00:00Z" });
    assert.equal(await restoreTransaction(db, next), false);
    assert.ok((await db.expenses.get(row.id)).deleted_at);
});
