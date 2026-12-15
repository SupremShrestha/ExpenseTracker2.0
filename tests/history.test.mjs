import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { openAccountDb } from "../src/database/schema.ts";
import { readTransactions } from "../src/database/queries.ts";
import { saveWallet, deleteWallet, readBalances } from "../src/database/wallets.ts";
import { addExpense, addCategory, updateExpense, updateIncome, deleteCategory,
    deleteTransaction, restoreTransaction, saveTransaction } from "../src/database/writes.ts";
import { readBin, readHistory, recover, previewRecovery } from "../src/database/history.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}
const coffee = { amount: 25.45, spent_on: "2026-12-12", note: "Coffee" };
const version = row => ({ revision: row.id, kind: row.kind, id: row.transaction_id });
const binTarget = row => ({ deletedAt: row.deletedAt, kind: row.kind, id: row.id });

test("reverting an edit preserves the transaction ID, records another version and keeps wallets accurate", async t => {
    const db = await open(t);
    const wallet = await saveWallet(db, "Cash", 5000);
    const category = await addCategory(db, "Food");
    const id = await addExpense(db, { ...coffee, wallet_id: wallet, category_id: category });
    await updateExpense(db, id, { note: "Coffee" });
    assert.equal((await readHistory(db)).length, 0);
    await updateExpense(db, id, { amount: 29.99, spent_on: "2027-01-01", wallet_id: null, category_id: null, note: "Tea" });
    const [edit] = await readHistory(db);
    assert.equal(edit.before.amountCents, 2545);
    assert.equal(edit.after.amountCents, 2999);
    const preview = await previewRecovery(db, version(edit));
    await recover(db, preview);
    assert.equal((await db.expenses.get(id)).dirty, 1);
    assert.equal((await db.expenses.get(id)).category_id, category);
    assert.equal((await readBalances(db)).balances.get(wallet), 2455);
    assert.equal((await readTransactions(db, "2027-01")).length, 0);
    const [reverted, original] = await readHistory(db);
    assert.equal(reverted.action, "revert");
    assert.deepEqual(reverted.before, original.after);
    assert.deepEqual(reverted.after, original.before);
    await recover(db, await previewRecovery(db, version(reverted)));
    assert.equal((await db.expenses.get(id)).note, "Tea");
    assert.equal(await db.expenses.count(), 1);
});

test("income and expenses with the same ID have independent histories and recycle bin entries", async t => {
    const db = await open(t);
    const id = await addExpense(db, coffee);
    const row = await db.expenses.get(id);
    const { spent_on, category_id: _category, ...fields } = row;
    await db.income.add({ ...fields, received_on: spent_on, amount: 50 });
    await updateIncome(db, id, { note: "Salary", amount: 60 });
    await updateExpense(db, id, { note: "Breakfast" });
    const [edit] = await readHistory(db, { kind: "income", id });
    assert.equal(edit.before.amountCents, 5000);
    await assert.rejects(previewRecovery(db, { kind: "expense", id, revision: edit.id }), /changed/);
    await recover(db, await previewRecovery(db, version(edit)));
    assert.equal((await db.income.get(id)).amount, 50);
    await deleteTransaction(db, "expense", id);
    const removed = await deleteTransaction(db, "income", id);
    assert.equal((await readBin(db)).length, 2);
    assert.equal((await readTransactions(db, null)).length, 0);
    await assert.rejects(updateIncome(db, id, { amount: 0 }), /no longer/);
    await recover(db, await previewRecovery(db, removed));
    assert.equal((await readBin(db))[0].kind, "expense");
    assert.equal((await readBalances(db)).balances.get(null), 5000);
    assert.equal(await restoreTransaction(db, removed), false);
});

test("restores fail on stale previews and do not silently move money after wallet or category removal", async t => {
    const db = await open(t);
    const wallet = await saveWallet(db, "Bank", 0);
    const category = await addCategory(db, "Food");
    const id = await addExpense(db, { ...coffee, category_id: category, wallet_id: wallet });
    await updateExpense(db, id, { amount: 19 });
    const preview = await previewRecovery(db, version((await readHistory(db))[0]));
    await updateExpense(db, id, { amount: 31 });
    await assert.rejects(recover(db, preview), /changed/);
    assert.equal((await db.expenses.get(id)).amount, 31);
    const deleted = await deleteTransaction(db, "expense", id);
    const planned = await previewRecovery(db, deleted);
    await deleteWallet(db, wallet);
    await deleteCategory(db, category);
    await assert.rejects(recover(db, planned), /changed/);
    const fallback = await previewRecovery(db, deleted);
    assert.ok(fallback.missingWallet && fallback.missingCategory);
    await recover(db, fallback);
    await assert.rejects(recover(db, fallback), /changed/);
    const result = await db.expenses.get(id);
    assert.equal(result.wallet_id, null);
    assert.equal(result.category_id, null);
    assert.equal(result.amount, 31);
});

test("legacy deletions can be restored and old undo requests cannot touch newer deletions", async t => {
    const db = await open(t);
    const id = await addExpense(db, coffee);
    await db.expenses.update(id, { deleted_at: "2025-05-01T00:00:00Z" });
    assert.equal((await readHistory(db)).length, 0);
    const [old] = await readBin(db);
    await recover(db, await previewRecovery(db, binTarget(old)));
    const removed = await deleteTransaction(db, "expense", id);
    await assert.rejects(previewRecovery(db, binTarget(old)), /changed/);
    assert.equal(await restoreTransaction(db, removed), true);
    assert.deepEqual((await readHistory(db)).map(r => r.action), ["restore", "delete", "restore"]);
});

test("history and recycle backups are opt-in and archived deletions never remove live entries", async t => {
    const source = await open(t);
    const target = await open(t);
    const id = await addExpense(source, coffee);
    await updateExpense(source, id, { note: "Corrected" });
    await deleteTransaction(source, "expense", id);
    const normal = await (await exportJson(source)).blob.text();
    assert.equal(normal.includes("Coffee"), false);
    const archive = await (await exportJson(source, true)).blob.text();
    const raw = JSON.parse(archive);
    assert.equal(raw.transaction_history.length, 2);
    assert.equal(raw.deleted_expenses.length, 1);
    const bad = { ...raw.transaction_history[0], id: crypto.randomUUID(), previous: "{" };
    raw.transaction_history.push(bad);
    assert.equal((await importJson(target, JSON.stringify(raw))).invalid, 1);
    assert.equal((await readBin(target)).length, 1);
    assert.equal((await target.expenses.get(id)).dirty, 0);
    await recover(target, await previewRecovery(target, binTarget((await readBin(target))[0])));
    assert.equal((await target.expenses.get(id)).dirty, 1);
    await importJson(target, archive);
    assert.equal((await readBin(target)).length, 0);
    const edit = (await readHistory(target)).find(r => r.action === "edit");
    await recover(target, await previewRecovery(target, version(edit)));
    assert.equal((await target.expenses.get(id)).note, "Coffee");
});

test("a newer backup edit can be reversed without removing the current receipt", async t => {
    const db = await open(t);
    const id = await addExpense(db, coffee);
    const receipt = "data:image/jpeg;base64," + btoa("\xff\xd8\xffimage\xff\xd9");
    await updateExpense(db, id, {}, receipt);
    const backup = JSON.parse(await (await exportJson(db)).blob.text());
    const expense = backup.expenses[0];
    expense.amount = 99.99;
    expense.updated_at = new Date(Date.parse(expense.updated_at) + 1000).toISOString();
    await importJson(db, JSON.stringify(backup));
    const [edit] = await readHistory(db);
    assert.equal(edit.action, "import");
    assert.equal(edit.after.amountCents, 9999);
    await recover(db, await previewRecovery(db, version(edit)));
    assert.equal((await db.expenses.get(id)).amount, 25.45);
    assert.equal((await db.receipts.get(id)).photo, receipt);
});

test("receipt changes never persist the photo in history and failed writes roll back", async t => {
    const db = await open(t);
    const id = await addExpense(db, coffee);
    const data = { id, kind: "expense", amountCents: 2545, date: coffee.spent_on, note: "Coffee", categoryId: null, walletId: null };
    await assert.rejects(saveTransaction(db, { ...data, receipt: "broken", amountCents: 50 }), /Invalid receipt/);
    assert.equal((await db.expenses.get(id)).amount, 25.45);
    assert.equal(await db.history.count(), 0);
    const receipt = "data:image/jpeg;base64," + btoa("\xff\xd8\xffimage\xff\xd9");
    await saveTransaction(db, { ...data, receipt });
    await deleteTransaction(db, "expense", id);
    await recover(db, await previewRecovery(db, binTarget((await readBin(db))[0])));
    assert.equal((await db.receipts.get(id)).photo, "");
    assert.deepEqual((await readHistory(db)).map(r => r.receipt_change), [null, "removed", "added"]);
    assert.equal(JSON.stringify(await db.history.toArray()).includes(receipt), false);
});
