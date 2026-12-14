import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { openAccountDb } from "../src/database/schema.ts";
import { equalShares, readDebts, saveDebt, settleDebt, removeDebtEntry } from "../src/database/debts.ts";
import { saveWallet, deleteWallet, readBalances } from "../src/database/wallets.ts";
import { readTransactions, readYearExpenses } from "../src/database/queries.ts";
import { readStatement, readSchedule } from "../src/database/statements.ts";
import { unreadAlerts } from "../src/features/notifications/alerts.ts";
import { readPurchasePlan } from "../src/database/purchasePlan.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";
import { exportCsv, importCsv } from "../src/services/backup/csv.ts";
import { addCategory, updateCategory, deleteCategory } from "../src/database/writes.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const start = "2025-12-30", end = "2026-01-02";
const base = { kind: "lent", amount_cents: 10000, recorded_on: start, due_on: end, note: "Train",
    wallet_id: null, category_id: null, person: "Maya", parent_id: null, shares: "[]" };
const bill = { ...base, kind: "split", person: "", note: "Dinner",
    shares: JSON.stringify(equalShares(10000, ["Maya", "Sam"])) };

test("loans and repayments in different wallets change cash without affecting income or expense", async t => {
    const db = await open(t);
    const cash = await saveWallet(db, "Cash", 20000);
    const a = await saveDebt(db, { ...base, wallet_id: cash });
    const b = await saveDebt(db, { ...base, kind: "borrowed", amount_cents: 7500, person: "Sam" });
    await settleDebt(db, a, "Maya", 5000, end, null);
    const refund = await settleDebt(db, b, "Sam", 7500, end, cash);
    const snapshot = await readStatement(db, { start, end });
    assert.equal(snapshot.entries.length, 0);
    assert.equal(snapshot.netCents, 0);
    assert.equal(snapshot.cash.length, 4);
    assert.deepEqual((await readBalances(db, start)).balances, new Map([[null, 7500], [cash, 10000]]));
    assert.deepEqual((await readBalances(db)).balances, new Map([[null, 12500], [cash, 2500]]));
    await assert.rejects(deleteWallet(db, cash), /loan/);
    await assert.rejects(removeDebtEntry(db, b), /Undo/);
    await removeDebtEntry(db, refund);
    await removeDebtEntry(db, b);
    assert.equal((await readBalances(db)).balances.get(null), 5000);
});

test("equal shares distribute every cent, post only my spending and update reminders after payments", async t => {
    const db = await open(t);
    const food = await addCategory(db, "Food");
    await updateCategory(db, food, { budget: 40 });
    const id = await saveDebt(db, { ...bill, category_id: food });
    assert.deepEqual(equalShares(10001, ["Maya", "Sam"]).map(p => p.cents), [3334, 3333]);
    const [d] = await readDebts(db);
    assert.equal(d.mine, 3334);
    assert.equal(d.outstanding, 6666);
    assert.equal((await readBalances(db)).balances.get(null), -10000);
    const alerts = await unreadAlerts(db, start);
    assert.equal(alerts.length, 3);
    assert.equal(alerts[0].label, "80% of budget reached");
    await settleDebt(db, id, "Sam", 3333, end, null);
    await settleDebt(db, id, "Maya", 2000, end, null);
    assert.deepEqual((await readSchedule(db, "2026-01", start)).map(r => [r.note, r.amountCents]), [["Maya", 1333]]);
    const statement = await readStatement(db, { start, end });
    assert.equal(statement.spentCents, 3334);
    assert.equal(statement.incomeCents, 0);
    assert.equal((await readYearExpenses(db, 2025))[0].amountCents, 3334);
    assert.equal((await readPurchasePlan(db, "new", start)).commitments, 0);
    await deleteCategory(db, food);
    assert.equal((await readTransactions(db, null))[0].categoryId, null);
    await settleDebt(db, id, "Maya", 1333, end, null);
    assert.equal((await readBalances(db)).balances.get(null), -3334);
    assert.equal((await unreadAlerts(db, start)).length, 0);
});

test("someone else paid, so only my share is due and my wallet changes on repayment", async t => {
    const db = await open(t);
    const id = await saveDebt(db, { ...bill, person: "Maya" });
    const [d] = await readDebts(db);
    assert.equal(d.owedToMe, false);
    assert.equal(d.accounts.length, 1);
    assert.equal(d.outstanding, 3334);
    assert.equal((await readBalances(db)).balances.get(null), 0);
    assert.equal((await readPurchasePlan(db, "new", start)).commitments, 3334);
    await settleDebt(db, id, "Maya", 1000, start, null);
    assert.equal((await readPurchasePlan(db, "new", start)).commitments, 2334);
    assert.equal((await readBalances(db)).balances.get(null), -1000);
    assert.equal((await readStatement(db, { start, end })).spentCents, 3334);
});

test("duplicate names, invalid dates, overpayment and concurrent full settlements are guarded", async t => {
    const db = await open(t);
    await assert.rejects(saveDebt(db, { ...bill, shares: JSON.stringify(equalShares(10000, ["Maya", "maya"])) }));
    await assert.rejects(saveDebt(db, { ...bill, amount_cents: 5000 }));
    await assert.rejects(saveDebt(db, { ...base, due_on: "2025-12-29" }));
    const id = await saveDebt(db, base);
    await assert.rejects(settleDebt(db, id, "Maya", 10001, end, null));
    await assert.rejects(settleDebt(db, id, "Maya", 1, "2025-12-29", null));
    await assert.rejects(settleDebt(db, id, "Other", 1, start, null));
    const pay = () => settleDebt(db, id, "Maya", 10000, end, null);
    const result = await Promise.allSettled([pay(), pay()]);
    assert.equal(result.filter(r => r.status === "fulfilled").length, 1);
    await assert.rejects(saveDebt(db, base, id), /Undo/);
    assert.equal((await readBalances(db)).balances.get(null), 0);
});

test("JSON restores bills and repayments together and CSV contains only my share", async t => {
    const db = await open(t), restored = await open(t);
    const id = await saveDebt(db, bill);
    await settleDebt(db, id, "Sam", 3333, start, null);
    const backup = JSON.parse(await (await exportJson(db)).blob.text());
    backup.debts.push({ ...backup.debts[0], id: crypto.randomUUID(), shares: "broken" });
    assert.equal((await importJson(restored, JSON.stringify(backup))).invalid, 1);
    assert.equal((await readDebts(restored))[0].outstanding, 3333);
    assert.equal((await readBalances(restored)).balances.get(null), -6667);
    const csv = await (await exportCsv(restored)).blob.text();
    assert.match(csv, /33.34,,Dinner/);
    assert.equal((await importCsv(restored, csv)).dupes, 1);
});
