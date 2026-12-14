import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { readCashFlow } from "../src/database/cashFlow.ts";
import { simulateSpending } from "../src/domain/cashFlow.ts";
import { saveWallet, addTransfer, deleteTransfer } from "../src/database/wallets.ts";
import { addExpense, addIncome, addRecurring, addGoal, deleteExpense } from "../src/database/writes.ts";
import { generateRecurring, occurrenceId } from "../src/services/recurringLogic.ts";
import { saveSubscription } from "../src/database/subscriptions.ts";
import { saveDebt, settleDebt } from "../src/database/debts.ts";
import { saveWish, purchaseWish } from "../src/database/wishlist.ts";
import { readPurchasePlan } from "../src/database/purchasePlan.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const start = "2025-12-30";

test("balances through today plus six days of payments, inclusive across New Year", async t => {
    const db = await open(t);
    const cash = await saveWallet(db, "Cash", 10000);
    await addIncome(db, { amount: 200.01, received_on: start, note: "Pay" });
    await addExpense(db, { amount: 1, spent_on: start });
    await addExpense(db, { amount: 120, spent_on: "2025-12-31", wallet_id: cash });
    await addIncome(db, { amount: 50, received_on: "2026-01-05", note: "Bonus" });
    await addExpense(db, { amount: 99, spent_on: "2026-01-06" });
    const transfer = { from_wallet_id: null, to_wallet_id: cash, amount_cents: 3000, transferred_on: "2026-01-02" };
    await addTransfer(db, transfer);
    await deleteTransfer(db, await addTransfer(db, transfer));
    const plan = await readCashFlow(db, start, 7);
    assert.equal(plan.end, "2026-01-05");
    assert.equal(plan.total, 29901);
    assert.equal(plan.commitments, 12000);
    assert.equal(plan.incoming, 5000);
    assert.equal(plan.closing, 22901);
    assert.deepEqual(plan.wallets.map(w => w.closing), [21901, 1000]);
    assert.equal(plan.wallets[1].low, -2000);
    assert.equal(plan.wallets[1].lowDate, "2025-12-31");
    assert.equal(plan.daily, 2557);
});

test("90 days clamp leap dates, suppress posted, moved and deleted occurrences, and skip paused renewals", async t => {
    const db = await open(t);
    const rule = { kind: "expense", note: "Rent", amount: 20, day_of_month: 31,
        starts_on: "2024-01-31", category_id: null };
    await addRecurring(db, rule);
    await addRecurring(db, { ...rule, kind: "income", note: "Pay", amount: 100 });
    const sub = { name: "Music", amount_cents: 125, first_due: "2024-01-31", interval_months: 1, paused: false, wallet_id: null };
    await saveSubscription(db, sub);
    await saveSubscription(db, { ...sub, paused: true });
    const preview = await readCashFlow(db, "2024-01-31", 90);
    assert.deepEqual(preview.timeline.filter(d => d.events.length).map(d => d.date),
        ["2024-01-31", "2024-02-29", "2024-03-31"]);
    assert.equal(preview.commitments, 6375);
    assert.equal(preview.incoming, 30000);
    assert.equal(await db.expenses.count(), 0);
    await generateRecurring(db, "2024-02-29");
    const id = (await db.recurring.filter(r => r.kind === "expense").first()).id;
    await deleteExpense(db, await occurrenceId(id, "2024-02"));
    const pay = (await db.income.where("received_on").equals("2024-02-29").first()).id;
    await db.income.update(pay, { received_on: "2024-03-01" });
    const plan = await readCashFlow(db, "2024-01-31", 90);
    assert.equal(plan.total, 8000);
    assert.equal(plan.commitments, 2375);
    assert.equal(plan.incoming, 20000);
    assert.equal(plan.timeline.find(d => d.date === "2024-03-01").events.length, 1);
});

test("only unpaid wish allocations and goal savings reduce allowance, never the projected wallet", async t => {
    const db = await open(t);
    await addIncome(db, { amount: 500, received_on: start, note: "Pay" });
    await addGoal(db, { name: "Trip", target: 500, saved: 25, deadline: null });
    const item = { name: "Bike", price_cents: 10000, saved_cents: 500, priority: "Want",
        target_on: "2026-01-01", link: "", note: "", photo: "", wallet_id: null, cooling: false };
    const id = await saveWish(db, item);
    const paid = await saveWish(db, { ...item, name: "Shoes" });
    await purchaseWish(db, paid, 10000, null, null, start);
    const plan = await readCashFlow(db, start, 30);
    assert.equal(plan.reserved, 3000);
    assert.equal(plan.commitments, 0);
    assert.equal(plan.closing, 40000);
    assert.equal(plan.daily, 1233);
    assert.equal((await readPurchasePlan(db, id, start)).reserved, 2500);
});

test("overdue debts use the remaining amount, skip overdue receipts and avoid duplicate shared spending", async t => {
    const db = await open(t);
    const loan = { kind: "borrowed", amount_cents: 10000, recorded_on: "2025-12-01", due_on: "2025-12-15",
        person: "Maya", wallet_id: null, note: "", parent_id: null, category_id: null, shares: "[]" };
    const id = await saveDebt(db, loan);
    await settleDebt(db, id, "Maya", 3000, "2025-12-09", null);
    await saveDebt(db, { ...loan, kind: "lent", person: "Sam" });
    await saveDebt(db, { ...loan, kind: "split", person: "", note: "Dinner", due_on: "2026-01-01",
        shares: JSON.stringify([{ name: "Sam", cents: 5000 }]) });
    const plan = await readCashFlow(db, start, 30);
    assert.equal(plan.total, -13000);
    assert.equal(plan.timeline[0].balance, -20000);
    assert.equal(plan.incoming, 5000);
    assert.equal(plan.commitments, 7000);
    assert.equal(plan.daily, 0);
    assert.equal((await readPurchasePlan(db, "new", start)).commitments, plan.commitments);
});

test("daily scenarios flag temporary shortfalls even when later income covers them", async t => {
    const db = await open(t);
    await addGoal(db, { name: "Trip", target: 500, saved: 10, deadline: null });
    await addIncome(db, { amount: 50, received_on: start, note: "Opening" });
    await addIncome(db, { amount: 200, received_on: "2026-01-05", note: "Pay" });
    const plan = await readCashFlow(db, start, 7);
    const scenario = simulateSpending(plan, 1000);
    assert.equal(scenario.belowSavings, "2026-01-03");
    assert.equal(scenario.shortfall, "2026-01-04");
    assert.deepEqual(scenario.low, { date: "2026-01-04", balance: -1000 });
    assert.equal(scenario.closing, 18000);
    assert.equal(simulateSpending(plan, 0).closing, 25000);
    assert.equal(await db.expenses.count(), 0);
});
