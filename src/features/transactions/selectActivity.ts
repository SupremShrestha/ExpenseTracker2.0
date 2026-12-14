import { signedCents, type Transaction, type TransactionKind } from "../../domain/transactions.ts";

export const LIST_LIMIT = 200;

type Filters = {
    kind: "all" | TransactionKind;
    wallet?: string;
    search: string;
    category: string;
    minCents: number;
    maxCents: number;
};

export function selectActivity(
    rows: Transaction[],
    catName: (id: string | null) => string,
    { kind, wallet = "all", search, category, minCents, maxCents }: Filters,
) {
    const query = search.trim().toLowerCase();
    const matches = new Map<string | null, boolean>();
    const shown: Transaction[] = [];
    const dailyNet = new Map<string, number>();
    let count = 0;
    let incomeCents = 0;
    let spentCents = 0;
    for (const row of rows) {
        if (kind !== "all" && row.kind !== kind) continue;
        if (wallet !== "all" && (row.paidBy || (row.walletId ?? "") !== wallet)) continue;
        const id = row.categoryId;
        if (category && (row.kind !== "expense" || (category === "none" ? id !== null : id !== category))) continue;
        // Empty and invalid bounds are NaN, so neither comparison matches.
        if (row.amountCents < minCents || row.amountCents > maxCents) continue;
        if (query && !row.note.toLowerCase().includes(query)) {
            if (row.kind === "income") {
                if (!"income".includes(query)) continue;
            } else {
                if (!matches.has(id)) matches.set(id, catName(id).toLowerCase().includes(query));
                if (!matches.get(id)) continue;
            }
        }
        if (count < LIST_LIMIT) shown.push(row);
        // A busy day can extend beyond the visible row limit.
        if (count < LIST_LIMIT || dailyNet.has(row.date)) {
            dailyNet.set(row.date, (dailyNet.get(row.date) ?? 0) + signedCents(row));
        }
        count++;
        if (row.kind === "income") incomeCents += row.amountCents;
        else spentCents += row.amountCents;
    }
    return { shown, count, dailyNet, incomeCents, spentCents, netCents: incomeCents - spentCents };
}
