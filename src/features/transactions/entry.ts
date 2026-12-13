import { asciiDigits, parseCents } from "../../domain/money.ts";

export function parseEntry(text: string) {
    const clean = text.trim().replace(/^(?:rs|npr|रु)\.?\s*(?=[०-९0-9])/i, "");
    const [raw = "", ...words] = clean.split(/\s+/);
    const amount = asciiDigits(raw);
    return { amount, note: words.join(" "), cents: parseCents(amount) };
}

// Prefer a literal category name, then use familiar words only when they
// point to a single existing category. Never create a category implicitly.
const hints = [
    { note: /(?:^| )(?:चिया|खाजा|मोमो|खाना|कफी)(?: |$)/, category: /(?:^| )(?:food|dining|खाना|खाजा)(?: |$)/ },
    { note: /(?:^| )(?:बस|ट्याक्सी|पेट्रोल|पठाओ)(?: |$)/, category: /(?:^| )(?:transport|travel|यातायात)(?: |$)/ },
    { note: /\b(coffee|tea|lunch|breakfast|dinner|momo|pizza|snack)\b/, category: /\b(food|dining|cafe|drinks|meals)\b/ },
    { note: /\b(bus|taxi|pathao|indrive|ride|petrol|fuel)\b/, category: /\b(transport|transportation|travel|commute)\b/ },
    { note: /\b(milk|vegetables|fruit|rice|bread)\b/, category: /\b(groceries|grocery|market)\b/ },
    { note: /\b(internet|wifi|electricity|water|recharge)\b/, category: /\b(utilities|bills)\b/ },
];

function normalize(text: string) {
    return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

export function suggestCategory(note: string, categories: { id: string; name: string }[]) {
    const text = normalize(note);
    if (!text) return "";
    const names = categories.map(c => ({ id: c.id, name: normalize(c.name) }));
    const literal = names.filter(c => c.name && ` ${text} `.includes(` ${c.name} `));
    if (literal.length) return literal.length === 1 ? literal[0].id : "";
    const candidates = names.filter(c => hints.some(h => h.note.test(text) && h.category.test(c.name)));
    return candidates.length === 1 ? candidates[0].id : "";
}

export function keypadInput(value: string, key: string, start: number, end: number) {
    if (key === "erase") {
        const caret = start === end ? Math.max(0, start - 1) : start;
        return { value: value.slice(0, caret) + value.slice(end), caret };
    }
    if (!/^[0-9.]$/.test(key)) return null;
    const insert = key === "." && start === 0 ? "0." : key;
    const next = value.slice(0, start) + insert + value.slice(end);
    if (!/^\d+(\.\d{0,2})?$/.test(next) || !Number.isFinite(parseCents(next))) return null;
    return { value: next, caret: start + insert.length };
}
