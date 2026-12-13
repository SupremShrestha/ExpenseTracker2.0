import { MAX_AMOUNT, parseAmount } from "../domain/money.ts";
export { MAX_AMOUNT, parseAmount };

export function isDate(value: unknown): value is string {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)
        || value.startsWith("0000")) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isMoney(value: unknown): value is number {
    return typeof value === "number" && value >= 0 && value <= MAX_AMOUNT
        && parseAmount(String(value)) === value;
}

export function isTimestamp(value: unknown): value is string {
    return typeof value === "string" && isDate(value.slice(0, 10))
        && Number.isFinite(Date.parse(value));
}

export function isUuid(value: unknown): value is string {
    return typeof value === "string" &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

// Older versions saved budgets without rounding. Preserve the category
// and normalize its limit to the same precision as a new budget.
export function restoredBudget(value: unknown): number | null {
    if (value == null) return null;
    if (typeof value !== "number" || value < 0) return NaN;
    return value < 0.005 ? 0 : parseAmount(String(value));
}
