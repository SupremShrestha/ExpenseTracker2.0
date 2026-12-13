import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { addExpense, addRecurring, deleteExpense, saveTransaction } from "../src/database/writes.ts";
import { addTransfer, saveWallet } from "../src/database/wallets.ts";
import { readSchedule, readStatement } from "../src/database/statements.ts";
import { monthRange, monthStats, weekRange } from "../src/features/insights/period.ts";
import { generateRecurring } from "../src/services/recurringLogic.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const spent = (date, amountCents) => ({ kind: "expense", date, amountCents, categoryId: "c" });

test("month to date excludes later entries in both months and counts each spending day once", () => {
    const rows = [spent("2026-01-02", 10), spent("2026-01-02", 20), spent("2026-01-04", 50),
        { kind: "income", date: "2026-01-01", amountCents: 100 }];
    const stats = monthStats("2026-01", "2026-01-03", rows,
        [spent("2025-12-03", 25), spent("2025-12-04", 200)]);
    assert.deepEqual(stats.daily, [0, 30, 0]);
    assert.equal(stats.noSpend, 2);
    assert.equal(stats.priorSpent, 25);
    assert.equal(stats.change, 20);
    assert.equal(stats.increase.change, 5);
    assert.equal(stats.projected, 310);
    assert.equal(stats.average, 10);
    assert.equal(stats.netCents, 70);
});

test("comparisons respect leap months, future months and an empty baseline", () => {
    assert.deepEqual(monthRange("2024-02"), { start: "2024-02-01", end: "2024-02-29" });
    assert.deepEqual(weekRange("2026-01-01"), { start: "2025-12-28", end: "2026-01-03" });
    const march = monthStats("2024-03", "2024-03-30", [spent("2024-03-01", 500)], []);
    assert.equal(march.compared, 29);
    assert.equal(march.change, null);
    const feb = monthStats("2024-02", "2024-03-01", [], [spent("2024-01-31", 10)]);
    assert.equal(feb.noSpend, 29);
    assert.equal(feb.priorSpent, 10);
    assert.equal(feb.projected, null);
    const future = monthStats("2024-04", "2024-03-30", [], []);
    assert.equal(future.average, null);
    assert.equal(future.noSpend, 0);
});

test("calendar previews clamp dates and never recreate moved or deleted payments", async t => {
    const db = await open(t);
    const rule = { kind: "expense", note: "Rent", amount: 550, day_of_month: 31,
        starts_on: "2024-02-01", category_id: null };
    await addRecurring(db, rule);
    await addRecurring(db, { ...rule, note: "Salary", kind: "income", day_of_month: 21 });
    await addRecurring(db, { ...rule, starts_on: "2024-03-01" });
    const preview = await readSchedule(db, "2024-02", "2024-02-21");
    assert.deepEqual(preview.map(r => r.date), ["2024-02-21", "2024-02-29"]);
    assert.equal(await db.expenses.count(), 0);
    assert.equal(await db.income.count(), 0);
    await generateRecurring(db, "2024-02-29");
    await db.income.update(preview[0].id, { received_on: "2024-03-01" });
    await deleteExpense(db, preview[1].id);
    assert.deepEqual(await readSchedule(db, "2024-02", "2024-02-21"), []);
});

test("statement uses inclusive endpoints and all matching rows and separates transfers", async t => {
    const db = await open(t);
    const wallet = await saveWallet(db, "Cash", 20000);
    const range = { start: "2025-12-30", end: "2026-01-02" };
    await addExpense(db, { amount: 100, spent_on: "2025-12-29" });
    await addExpense(db, { amount: 100, spent_on: "2026-01-03" });
    await db.expenses.bulkAdd(Array.from({ length: 201 }, (_, i) => ({
        id: crypto.randomUUID(), spent_on: range.start, amount: 0.01, wallet_id: wallet,
        note: "Bus", category_id: null, deleted_at: i === 0 ? "2025-12-30T01:00:00Z" : null,
    })));
    await saveTransaction(db, {
        kind: "income", amountCents: 350, categoryId: null, walletId: null, note: "Refund", date: range.end,
    });
    await addTransfer(db, { transferred_on: range.end, from_wallet_id: null, to_wallet_id: wallet, amount_cents: 5000 });
    const s = await readStatement(db, range);
    assert.equal(s.entries.length, 201);
    assert.equal(s.entries[0].wallet, "Cash");
    assert.equal(s.transfers.length, 1);
    assert.equal(s.transfers[0].from, "Main");
    assert.equal(s.spentCents, 200);
    assert.equal(s.netCents, 150);
    assert.deepEqual(s.categories, [{ name: "Uncategorized", cents: 200 }]);
    await assert.rejects(readStatement(db, { start: range.end, end: range.start }), /Invalid/);
});
