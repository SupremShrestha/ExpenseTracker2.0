import assert from "node:assert/strict";
import test from "node:test";
import { isDate, isMoney, isTimestamp, isUuid, parseAmount, restoredBudget, MAX_AMOUNT } from "../src/utils/validation.ts";

test("budgets and filters use the whole grouped amount", () => {
    assert.equal(parseAmount("1,000"), 1000);
    assert.equal(parseAmount(" 1,234,567.89 "), 1234567.89);
    assert.equal(parseAmount("12,34,567.89"), 1234567.89);
    assert.equal(parseAmount(".5"), 0.5);
    assert.equal(parseAmount("0"), 0);
});

test("partial numbers and malformed grouping are rejected", () => {
    for (const text of ["", " ", ".", "1.2.3", "12abc", "1,5", "1,,000", "12,", "-1", "1e9"]) {
        assert.ok(Number.isNaN(parseAmount(text)), text);
    }
});

test("rounding happens before checking the minimum and database limit", () => {
    assert.equal(parseAmount("1.005"), 1.01);
    assert.equal(parseAmount("0.004"), 0);
    assert.equal(parseAmount("999999999999.99"), MAX_AMOUNT);
    assert.ok(Number.isNaN(parseAmount("999999999999.995")));
});

test("dates must exist on the calendar, including leap days", () => {
    assert.ok(isDate("2024-02-29"));
    for (const value of ["2023-02-29", "2026-02-30", "2026-13-01", "0000-01-01", "2026-1-01", null]) {
        assert.equal(isDate(value), false);
    }
});

test("backup field validation accepts app and Supabase representations", () => {
    assert.ok(isMoney(MAX_AMOUNT));
    assert.ok(!isMoney(1.001));
    assert.ok(!isMoney("100"));
    assert.ok(isTimestamp("2026-12-11T14:00:01.000Z"));
    assert.ok(isTimestamp("2026-12-11T14:00:01.123456+00:00"));
    assert.ok(!isTimestamp("2026-02-30T14:00:01Z"));
    assert.ok(!isTimestamp("bad"));
    assert.ok(isUuid(crypto.randomUUID()));
    assert.ok(!isUuid("bad"));
});

test("old category budgets are rounded on restore without losing empty budgets", () => {
    assert.equal(restoredBudget(12.345), 12.35);
    assert.equal(restoredBudget(0), 0);
    assert.equal(restoredBudget(null), null);
    assert.ok(Number.isNaN(restoredBudget("12abc")));
});
