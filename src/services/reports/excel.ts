import writeExcelFile, { type Cell, type Row } from "write-excel-file/browser";
import type { Statement } from "../../database/statements";
import { fromCents } from "../../domain/money.ts";
import { signedCents } from "../../domain/transactions.ts";

function heading(...labels: string[]): Row {
    return labels.map(value => ({
        value, fontWeight: "bold", backgroundColor: "#171717", textColor: "#FFFFFF",
        height: 25, alignVertical: "center",
    }));
}

const text = (value: string): Cell => ({ type: String, value, wrap: true });
const money = (cents: number): Cell => ({
    type: Number, value: fromCents(cents), format: '#,##0.00;-#,##0.00;0.00',
});
// A date serial represents a calendar day without a local timezone offset.
const day = (date: string): Cell => ({
    type: Number, value: Date.parse(date + "T00:00:00Z") / 86400000 + 25569, format: "yyyy-mm-dd",
});
const widths = (...values: number[]) => values.map(width => ({ width }));

// Explicit ranges let Excel filter styled data rows, including the header.
const filter = (rows: number, columns: number) => rows > 0 && ({
    from: { row: 1, column: 1 }, to: { row: rows + 1, column: columns },
});

export function excelStatement(s: Statement) {
    const summary: Row[] = [
        heading("Khata  /  Statement", "All wallets"),
        ["From", day(s.start)], ["Through", day(s.end)],
        ["Income", money(s.incomeCents)], ["Expenses", money(s.spentCents)],
        ["Net change", money(s.netCents)], ["Transactions", s.entries.length],
        ["Transfers (excluded from net)", s.transfers.length],
        [], heading("Spending by category", "Amount"),
        ...s.categories.map(c => [text(c.name), money(c.cents)]),
    ];
    return writeExcelFile([
        { sheet: "Summary", data: summary, columns: widths(36, 24), showGridLines: false },
        {
            sheet: "Transactions", columns: widths(16, 16, 25, 25, 46, 22),
            stickyRowsCount: 1, autoFilter: filter(s.entries.length, 6),
            data: [
                heading("Date", "Type", "Wallet", "Category", "Description", "Net amount"),
                ...s.entries.map(r => [
                    day(r.date), r.kind === "income" ? "Income" : "Expense",
                    text(r.wallet), text(r.category), text(r.note), money(signedCents(r)),
                ]),
            ],
        },
        {
            sheet: "Transfers", columns: widths(16, 28, 28, 22),
            stickyRowsCount: 1, autoFilter: filter(s.transfers.length, 4),
            data: [
                heading("Date", "From", "To", "Amount"),
                ...s.transfers.map(t => [day(t.date), text(t.from), text(t.to), money(t.amountCents)]),
            ],
        },
        {
            sheet: "Debt activity", columns: widths(16, 20, 32, 25, 22),
            stickyRowsCount: 1, autoFilter: filter(s.cash.length, 5),
            data: [
                heading("Date", "Type", "Person or bill", "Wallet", "Cash change"),
                ...s.cash.map(r => [day(r.date), r.label, text(r.name), text(r.wallet), money(r.change)]),
            ],
        },
    ]).toBlob();
}
