import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/db.ts";
import { readExpenses, selectActivity, spendingWeek } from "../src/expenses.ts";

const filters = { search: "", category: "", min: NaN, max: NaN };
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
        id, amount: 0.1, category_id: id % 2 ? "c" : null, note: "",
    }));
    let calls = 0;
    const result = selectActivity(rows, id => {
        calls++;
        return catName(id);
    }, { ...filters, search: " GROCERIES " });
    assert.equal(result.count, 5000);
    assert.equal(result.total, 500);
    assert.deepEqual(result.shown, rows.filter(r => r.category_id).slice(0, 200));
    assert.equal(calls, 2);
});

test("note, category and inclusive amount filters work together", () => {
    const rows = [
        { amount: 2, category_id: null, note: "Tea" },
        { amount: 4, category_id: null, note: "tea and lunch" },
        { amount: 5, category_id: null, note: "tea" },
        { amount: 4, category_id: "c", note: "tea" },
    ];
    const result = selectActivity(rows, catName, {
        search: "TEA", category: "none", min: 2, max: 4,
    });
    assert.deepEqual(result, { shown: rows.slice(0, 2), count: 2, total: 6 });
    assert.equal(selectActivity(rows, catName, { ...filters, category: "c" }).count, 1);
    assert.equal(selectActivity(rows, catName, { ...filters, search: "uncategorized" }).count, 3);
    assert.equal(selectActivity(rows, catName, { ...filters, min: 6 }).count, 0);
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
