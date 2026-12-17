import { test } from "node:test";
import assert from "node:assert/strict";
import { widgetSpending } from "../src/mobile/widgetSpending.ts";

test("widget summaries cross a month boundary without including future records or private fields", () => {
    const data = widgetSpending("2026-12-01", [
        { date: "2026-11-29", kind: "income", amountCents: 500 },
        { date: "2026-11-30", kind: "expense", amountCents: 100 },
        { date: "2026-12-01", kind: "expense", amountCents: 200, note: "private" },
        { date: "2026-12-02", kind: "income", amountCents: 1000 },
    ], String);
    assert.deepEqual(data.week, { income: "500", expenses: "300", net: "200", spentPercent: 60 });
    assert.deepEqual(data.month, { income: "0", expenses: "200", net: "-200", spentPercent: null });
    assert.deepEqual(data.today, data.month);
    assert.deepEqual(data.weekBars, [0, 50, 100, 0, 0, 0, 0]);
    assert.equal(data.todayCount, 1);
    assert.ok(!JSON.stringify(data).includes("private"));
});

test("daily, weekly and monthly net stay distinct when expenses exceed daily income", () => {
    const data = widgetSpending("2026-12-16", [
        { date: "2026-12-01", kind: "income", amountCents: 1000 },
        { date: "2026-12-13", kind: "income", amountCents: 200 },
        { date: "2026-12-16", kind: "income", amountCents: 1 },
        { date: "2026-12-16", kind: "expense", amountCents: 300 },
    ], String);
    assert.equal(data.today.net, "-299");
    assert.equal(data.today.spentPercent, 101);
    assert.equal(data.week.net, "-99");
    assert.equal(data.month.net, "901");
});
