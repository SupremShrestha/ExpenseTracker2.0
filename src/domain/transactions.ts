export type TransactionKind = "expense" | "income";

// Only expenses participate in category budgets. IDs are unique within a
// kind, so an income and an expense may legitimately share an ID.
export type Transaction = {
    id: string;
    date: string;
    createdAt: string;
    note: string;
    amountCents: number;
    walletId: string | null;
    splitId?: string;
    paidBy?: string;
} & (
    | { kind: "expense"; categoryId: string | null }
    | { kind: "income"; categoryId: null }
);

export type Spending = Extract<Transaction, { kind: "expense" }>;

export function signedCents(row: Transaction) {
    return row.kind === "income" ? row.amountCents : -row.amountCents;
}

export function spendingByCategory(rows: Spending[]) {
    const totals = new Map<string | null, number>();
    for (const { categoryId, amountCents } of rows) {
        totals.set(categoryId, (totals.get(categoryId) ?? 0) + amountCents);
    }
    return totals;
}

export function summarize(rows: Transaction[]) {
    let incomeCents = 0;
    let spentCents = 0;
    for (const row of rows) {
        if (row.kind === "income") incomeCents += row.amountCents;
        else spentCents += row.amountCents;
    }
    return { incomeCents, spentCents, netCents: incomeCents - spentCents };
}
