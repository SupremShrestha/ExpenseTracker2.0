// Supabase stores money as numeric(14, 2).
export const MAX_CENTS = 99_999_999_999_999;
export const MAX_AMOUNT = MAX_CENTS / 100;

// Accept ungrouped amounts, 1,234,567 and 12,34,567. Check the entire
// input before removing separators so a typo can't change the amount.
export function asciiDigits(value: string) {
    return value.replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966));
}

export function parseCents(input: string): number {
    const text = asciiDigits(input.trim());
    if (!/^(?:[\d,]+(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
    const [whole, fraction = ""] = text.split(".");
    if (whole.includes(",") &&
        !/^\d{1,3}(?:,\d{3})+$/.test(whole) &&
        !/^\d{1,2}(?:,\d{2})+,\d{3}$/.test(whole)) return NaN;

    // Round from decimal digits, avoiding floating-point errors like 1.005 → 1.
    const cents = Number(whole.replaceAll(",", "")) * 100
        + Number(fraction.slice(0, 2).padEnd(2, "0"))
        + (fraction.charAt(2) >= "5" ? 1 : 0);
    return cents <= MAX_CENTS ? cents : NaN;
}

export function fromCents(cents: number) {
    return cents / 100;
}

// Stored and synced amounts are decimal numbers. New values already have
// two decimal places. Older budgets may need decimal half-up rounding.
export function toCents(amount: number) {
    const scaled = amount * 100;
    if (Number.isInteger(scaled)) return scaled;
    if (Math.abs(amount) < 0.005) return 0;
    return Math.sign(amount) * parseCents(String(Math.abs(amount)));
}

export function parseAmount(input: string) {
    return fromCents(parseCents(input));
}
