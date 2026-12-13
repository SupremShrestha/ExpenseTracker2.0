// Supabase stores money as numeric(14, 2).
export const MAX_AMOUNT = 999_999_999_999.99;

// Accept ungrouped amounts, 1,234,567 and 12,34,567. Check the entire
// input before removing separators so a typo can't change the amount.
export function parseAmount(input: string): number {
    const text = input.trim();
    if (!/^(?:[\d,]+(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
    const [whole, fraction = ""] = text.split(".");
    if (whole.includes(",") &&
        !/^\d{1,3}(?:,\d{3})+$/.test(whole) &&
        !/^\d{1,2}(?:,\d{2})+,\d{3}$/.test(whole)) return NaN;

    // Round from decimal digits, avoiding floating-point errors like 1.005 → 1.
    const cents = Number(whole.replaceAll(",", "")) * 100
        + Number(fraction.slice(0, 2).padEnd(2, "0"))
        + (fraction.charAt(2) >= "5" ? 1 : 0);
    return cents / 100 <= MAX_AMOUNT ? cents / 100 : NaN;
}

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
