import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { openAccountDb } from "../src/database/schema.ts";
import { currentLimit, readBudget, saveBudget, stopped } from "../src/database/budgets.ts";
import { addExpense, addIncome, addRecurring, deleteExpense, updateExpense } from "../src/database/writes.ts";
import { equalShares, saveDebt } from "../src/database/debts.ts";
import { addTransfer, saveWallet } from "../src/database/wallets.ts";
import { saveSubscription } from "../src/database/subscriptions.ts";
import { markRead, unreadAlerts } from "../src/features/notifications/alerts.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";

const plan = { limit_cents: 10000, rollover: true, free_days: 31, reduce_percent: 10 };
const day = "2024-02-10";
const spend = (db, amount, spent_on = day) => addExpense(db, { amount, spent_on });
async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

test("one-month rollover uses closed base budgets, follows edits and respects stop dates", async t => {
    const db = await open(t);
    await saveBudget(db, "2023-12", plan);
    await saveBudget(db, "2024-03", stopped);
    await saveBudget(db, "2024-05", plan);
    await spend(db, 50, "2023-12-20");
    const id = await spend(db, 80.01, "2024-01-31");
    await spend(db, 10.02);
    const history = await readBudget(db, "2024-02", day, true);
    assert.equal(history.length, 6);
    const [feb, jan, dec, nov] = history;
    assert.equal(nov.plan, undefined);
    assert.equal(dec.limit, 10000);
    assert.equal(jan.limit, 15000);
    assert.equal(jan.allowance, null);
    assert.equal(feb.carry, 1999);
    assert.equal(feb.limit, await currentLimit(db, "2024-02"));
    assert.equal(feb.daysLeft, 20);
    assert.equal(feb.allowance, 549);
    assert.equal(feb.goal, 29);
    assert.equal(feb.noSpend, 9);
    assert.equal(feb.projection, 2906);
    assert.equal(feb.target, 7200);
    assert.equal(await currentLimit(db, "2024-04"), 0);
    assert.equal(await currentLimit(db, "2024-05"), 10000);
    await updateExpense(db, id, { amount: 110 });
    assert.equal(await currentLimit(db, "2024-02"), 10000);
    await deleteExpense(db, id);
    assert.equal(await currentLimit(db, "2024-02"), 20000);
});

test("reserves future expenses, renewals and recurring payments without treating them as spending", async t => {
    const db = await open(t);
    await saveBudget(db, "2024-02", plan);
    await spend(db, 5);
    await spend(db, 60, "2024-02-29");
    await addRecurring(db, { amount: 15, kind: "expense", note: "Rent", starts_on: day,
        category_id: null, day_of_month: 31 });
    await saveSubscription(db, { name: "Music", amount_cents: 500, first_due: "2024-02-28",
        interval_months: 1, wallet_id: null, paused: false });
    const [row] = await readBudget(db, "2024-02", day);
    assert.equal(row.upcoming, 8000);
    assert.deepEqual([row.booked, row.recurring, row.renewals], [6000, 1500, 500]);
    assert.equal(row.spent, 500);
    assert.equal(row.projection, 8500);
    assert.equal(row.target, null);
    assert.equal(row.allowance, 75);
    assert.equal(row.noSpend, 9);
    const [future] = await readBudget(db, "2024-03", day);
    assert.equal(future.carry, 0);
    assert.equal(future.target, null);
    assert.equal(future.noSpend, 0);
    assert.equal(future.daysLeft, 31);
    await spend(db, 20);
    assert.equal((await readBudget(db, "2024-02", day))[0].allowance, 0);
});

test("only personal spending affects the budget and the final day still has an allowance", async t => {
    const db = await open(t);
    await saveBudget(db, "2024-02", plan);
    const cash = await saveWallet(db, "Cash", 5000);
    await addTransfer(db, { from_wallet_id: null, to_wallet_id: cash, amount_cents: 8000, transferred_on: day });
    await addIncome(db, { amount: 800, received_on: day });
    const debt = { kind: "lent", amount_cents: 10000, recorded_on: day, due_on: null,
        note: "Bill", wallet_id: null, category_id: null, person: "Sam", parent_id: null, shares: "[]" };
    await saveDebt(db, debt);
    await saveDebt(db, { ...debt, kind: "split", person: "", shares: JSON.stringify(equalShares(10000, ["Sam"])) });
    const [row] = await readBudget(db, "2024-02", "2024-02-29");
    assert.equal(row.spent, 5000);
    assert.equal(row.daysLeft, 1);
    assert.equal(row.allowance, 5000);
    assert.equal(row.projection, 5000);
});

test("overall alerts use the limit with rollover, independently acknowledge 80% and 100%", async t => {
    const db = await open(t);
    await saveBudget(db, "2024-01", plan);
    await spend(db, 75, "2024-01-20");
    await spend(db, 99.99);
    await spend(db, 100, "2024-02-11");
    assert.equal((await unreadAlerts(db, day)).length, 0);
    await spend(db, 0.01);
    const alerts = await unreadAlerts(db, day);
    assert.equal(alerts[0].limit, 12500);
    assert.equal(alerts[0].label, "80% of budget reached");
    await markRead(db, alerts);
    assert.equal((await unreadAlerts(db, day)).length, 0);
    await spend(db, 25);
    assert.equal((await unreadAlerts(db, day))[0].label, "100% of budget reached");
});

test("JSON round trip preserves valid settings and stopped months, skips invalid values", async t => {
    const db = await open(t);
    const dest = await open(t);
    await saveBudget(db, "2024-02", plan);
    await saveBudget(db, "2024-03", stopped);
    const raw = JSON.parse(await (await exportJson(db)).blob.text());
    assert.equal(raw.monthly_budgets.length, 2);
    const [row] = raw.monthly_budgets;
    for (const patch of [{ id: "2024-13" }, { limit_cents: 0.5 }, { reduce_percent: 101 },
        { rollover: 1 }, { free_days: -1 }, { limit_cents: 0 }]) {
        raw.monthly_budgets.push({ ...row, ...patch });
    }
    assert.deepEqual(await importJson(dest, JSON.stringify(raw)), { added: 2, updated: 0, current: 0, invalid: 6 });
    assert.equal(await currentLimit(dest, "2024-02"), 10000);
    assert.equal(await currentLimit(dest, "2024-03"), 0);
    assert.equal(await dest.budgets.where("dirty").equals(1).count(), 2);
});
