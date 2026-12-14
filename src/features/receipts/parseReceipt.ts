import { asciiDigits, parseCents } from "../../domain/money.ts";
import { isDate } from "../../utils/validation.ts";

export type ReceiptFields = { merchant?: string; date?: string; cents?: number };

// Accept ISO or local day-first dates. Never interpret a BS year as Gregorian.
function receiptDate(line: string) {
    if (/\b(?:expiry|exp|expires|due|bs)\b/i.test(line)) return;
    const match = line.match(/\b(\d{4}|\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{1,2})\b/);
    if (!match) return;
    const [, a, m, b] = match;
    const [year, day] = a.length === 4 ? [a, b] : [b, a];
    const date = [year, m.padStart(2, "0"), day.padStart(2, "0")].join("-");
    if (Number(year) >= 1990 && Number(year) <= new Date().getFullYear() + 1 && isDate(date)) return date;
}

const totals = [
    /\b(?:grand\s*total|net\s*(?:amount|total)|total\s*(?:payable|due)|amount\s*(?:due|payable))\b/i,
    /\btotal\b/i,
    /\b(?:amount paid|paid|payable)\b/i,
];

export function parseReceipt(text: string): ReceiptFields {
    const lines = asciiDigits(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const fields: ReceiptFields = {};
    let best = totals.length;
    for (const [index, line] of lines.entries()) {
        const date = receiptDate(line);
        if (date && !fields.date) fields.date = date;
        if (index < 5 && !fields.merchant && !date && line.length <= 80 && /[a-z]{3}/i.test(line)
            && !/\b(?:invoice|receipt|bill|cash|vat|tax|pan|tel|phone|date|order|subtotal|total|paid|amount|change|items?|customer|qty|thank|www)\b|[@:]/i.test(line))
            fields.merchant = line;
        if (/\b(?:sub\s*total|tax|vat|discount|savings|change|tendered|refund|items?|qty|quantity)\b/i.test(line)) continue;
        const rank = totals.findIndex(pattern => pattern.test(line));
        if (rank < 0 || rank > best) continue;
        const after = line.split(totals[rank])[1].trim() || lines[index + 1] || "";
        const value = after.match(/^(?:amount|price)?[\s:=]*(?:npr|rs\.?|रु\.?|[$₹])?\s*([\d,]+(?:\.\d{1,2})?)(?:\s*(?:npr|rs\.?|\/-))?\s*$/i);
        if (!value) continue;
        const cents = parseCents(value[1]);
        if (cents > 0) {
            fields.cents = cents;
            best = rank;
        }
    }
    return fields;
}
