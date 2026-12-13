import type { AccountDb, Expense } from './db';

// The spent_on index already orders ties by ID. Read it in bulk, then
// reverse in memory so IndexedDB doesn't need a separate event per row.
export async function readExpenses(db: AccountDb, month: string | null) {
    const query = month === null
        ? db.expenses.orderBy('spent_on')
        : db.expenses.where('spent_on').between(`${month}-01`, `${month}-32`);
    const rows = await query.toArray();
    return rows.filter(row => !row.deleted_at).reverse();
}

export const LIST_LIMIT = 200;

type Filters = {
    search: string;
    category: string;
    min: number;
    max: number;
};

export function selectActivity(
    rows: Expense[],
    catName: (id: string | null) => string,
    { search, category, min, max }: Filters,
) {
    const query = search.trim().toLowerCase();
    const matches = new Map<string | null, boolean>();
    const shown: Expense[] = [];
    let count = 0;
    let cents = 0;
    for (const row of rows) {
        const id = row.category_id;
        if (category && (category === 'none' ? id !== null : id !== category)) continue;
        // Empty and invalid bounds are NaN, so neither comparison matches.
        if (row.amount < min || row.amount > max) continue;
        if (query && !row.note.toLowerCase().includes(query)) {
            if (!matches.has(id)) matches.set(id, catName(id).toLowerCase().includes(query));
            if (!matches.get(id)) continue;
        }
        if (count < LIST_LIMIT) shown.push(row);
        count++;
        cents += Math.round(row.amount * 100);
    }
    return { shown, count, total: cents / 100 };
}

// Anchor week navigation to the initial range. Only the displayed endpoints
// are clamped so moving back and forth at a month boundary is reversible.
export function spendingWeek(month: string, today: string, offset: number) {
    const [year, number] = month.split("-").map(Number);
    const last = new Date(year, number, 0).getDate();
    const currentMonth = today.slice(0, 7);
    const end = month === currentMonth ? Number(today.slice(8)) : month < currentMonth ? last : 7;
    const start = Math.max(1, Math.min(last - 6, Math.max(1, end - 6) + offset * 7));
    const days = Array.from({ length: 7 }, (_, i) => new Date(year, number - 1, start + i));
    return { start, last, days };
}
