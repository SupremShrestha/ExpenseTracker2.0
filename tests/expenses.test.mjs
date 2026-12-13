import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import {
    readExpenses, readFrequentCategories, readIncome, readYearExpenses,
} from "../src/database/queries.ts";
import { spendingWeek } from "../src/features/dashboard/spendingWeek.ts";
import { selectActivity } from "../src/features/transactions/selectActivity.ts";

const filters = { search: "", category: "", kind: "all", minCents: NaN, maxCents: NaN };
const catName = id => id === "c" ? "Groceries" : "Uncategorized";

test("monthly and all-month queries preserve newest-first order, ties and soft deletes", async t => {
    const db = await openAccountDb("history");
    t.after(() => db.close());
    await db.expenses.bulkAdd([
        { id: "a", spent_on: "2024-02-01" },
        { id: "c", spent_on: "2024-02-29" },
        { id: "b", spent_on: "2024-02-29" },
        { id: "d", spent_on: "2024-03-01" },
        { id: "e", spent_on: "2024-02-20", deleted_at: "2024-03-01" },
        { id: "f", spent_on: "2024-01-31" },
    ]);
    const monthly = await readExpenses(db, "2024-02");
    const all = await readExpenses(db, null);
    assert.deepEqual(monthly.map(e => e.id), ["c", "b", "a"]);
    assert.deepEqual(all.map(e => e.id), ["d", "c", "b", "a", "f"]);
});

test("only the first 200 matches render while counts and totals include all matches", () => {
    const rows = Array.from({ length: 10_000 }, (_, id) => ({
        id, date: "2026-01-01", kind: "expense", amountCents: 10, categoryId: id % 2 ? "c" : null, note: "",
    }));
    let calls = 0;
    const result = selectActivity(rows, id => {
        calls++;
        return catName(id);
    }, { ...filters, search: " GROCERIES " });
    assert.equal(result.count, 5000);
    assert.equal(result.spentCents, 50_000);
    assert.equal(result.dailyNet.get("2026-01-01"), -50_000);
    assert.deepEqual(result.shown, rows.filter(r => r.categoryId).slice(0, 200));
    assert.equal(calls, 2);
});

test("note, category and inclusive amount filters work together", () => {
    const rows = [
        { date: "2026-01-01", kind: "expense", amountCents: 200, categoryId: null, note: "Tea" },
        { date: "2026-01-01", kind: "expense", amountCents: 400, categoryId: null, note: "tea and lunch" },
        { date: "2026-01-01", kind: "expense", amountCents: 500, categoryId: null, note: "tea" },
        { date: "2026-01-01", kind: "expense", amountCents: 400, categoryId: "c", note: "tea" },
    ];
    const result = selectActivity(rows, catName, {
        search: "TEA", category: "none", kind: "all", minCents: 200, maxCents: 400,
    });
    assert.deepEqual(result, { shown: rows.slice(0, 2), count: 2, spentCents: 600, incomeCents: 0,
        dailyNet: new Map([["2026-01-01", -600]]), netCents: -600 });
    assert.equal(selectActivity(rows, catName, { ...filters, category: "c" }).count, 1);
    assert.equal(selectActivity(rows, catName, { ...filters, search: "uncategorized" }).count, 3);
    assert.equal(selectActivity(rows, catName, { ...filters, minCents: 600 }).count, 0);
});

test("seven-day chart keeps its anchor after a partial step at month boundaries", () => {
    const range = offset => spendingWeek("2026-12", "2026-12-13", offset);
    assert.deepEqual([-1, 0, 1, 2, 3, 2, 1, 0, -1, 0].map(i => range(i).start),
        [1, 7, 14, 21, 25, 21, 14, 7, 1, 7]);
    assert.equal(range(3).days[6].getDate(), 31);
});

test("seven-day chart handles leap days, future months and early current months", () => {
    assert.equal(spendingWeek("2024-02", "2024-03-01", 0).start, 23);
    assert.equal(spendingWeek("2025-02", "2025-03-01", 0).start, 22);
    assert.equal(spendingWeek("2026-04", "2026-03-29", 0).start, 1);
    assert.equal(spendingWeek("2026-01", "2026-01-02", 0).start, 1);
});

test("monthly income and yearly expenses exclude deleted rows and the next period", async t => {
    const db = await openAccountDb("date-ranges");
    t.after(() => db.close());
    const dates = ["2023-12-31", "2024-01-01", "2024-12-01", "2024-12-20", "2024-12-31", "2025-01-01"];
    const rows = dates.map(date => ({
        id: date, deleted_at: date === "2024-12-20" ? "2024-12-21" : null,
    }));
    await db.expenses.bulkAdd(rows.map(row => ({ ...row, spent_on: row.id })));
    await db.income.bulkAdd(rows.map(row => ({ ...row, received_on: row.id })));
    const income = await readIncome(db, "2024-12");
    const expenses = await readYearExpenses(db, 2024);
    assert.deepEqual(income.map(row => row.id), ["2024-12-31", "2024-12-01"]);
    assert.deepEqual(expenses.map(row => row.id), ["2024-01-01", "2024-12-01", "2024-12-31"]);
});

test("category shortcuts count only the last 300 active categorized expenses", async t => {
    const db = await openAccountDb("shortcuts");
    t.after(() => db.close());
    const recent = Array.from({ length: 300 }, (_, index) => ({
        id: String(index), spent_on: "2024-04-01", category_id: index < 200 ? "food" : "transport",
    }));
    await db.expenses.bulkAdd([
        ...recent,
        { id: "older", spent_on: "2024-03-31", category_id: "travel" },
        { id: "deleted", spent_on: "2024-04-02", category_id: "other", deleted_at: "2024-04-03" },
        { id: "no-category", spent_on: "2024-04-02", category_id: null },
    ]);
    assert.deepEqual(await readFrequentCategories(db), ["food", "transport"]);
});
