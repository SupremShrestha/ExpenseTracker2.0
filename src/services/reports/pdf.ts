import { jsPDF } from "jspdf";
import { autoTable, type CellHookData } from "jspdf-autotable";
import type { Statement } from "../../database/statements";
import { fromCents } from "../../domain/money.ts";
import { signedCents } from "../../domain/transactions.ts";

const format = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (cents: number) => format.format(fromCents(cents));

// The standard PDF font covers Latin text. Draw other scripts with the
// browser's fonts and shaping engine, keeping numbers and headings selectable.
function unicodeCells(doc: jsPDF) {
    let lines: string[] = [];
    return {
        willDrawCell({ cell, section }: CellHookData) {
            lines = [];
            if (section === "body" && cell.text.some(line => /[^\x20-\x7e]/.test(line))) {
                lines = cell.text;
                cell.text = [];
            }
        },
        didDrawCell({ cell }: CellHookData) {
            if (!lines.length) return;
            const canvas = document.createElement("canvas");
            const width = cell.width - cell.padding("horizontal");
            const height = cell.height - cell.padding("vertical");
            canvas.width = Math.ceil(width * 4);
            canvas.height = Math.ceil(height * 4);
            const ctx = canvas.getContext("2d")!;
            ctx.scale(4, 4);
            ctx.font = `${cell.styles.fontSize}px sans-serif`;
            ctx.textBaseline = "middle";
            lines.forEach((line, i) => ctx.fillText(line, 0, (i + .5) * height / lines.length, width));
            doc.addImage(canvas, "PNG", cell.x + cell.padding("left"), cell.y + cell.padding("top"), width, height);
        },
    };
}

export function pdfStatement(s: Statement) {
    const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    const margin = 36;
    const inner = width - 2 * margin;
    const count = (n: number, type: string) => n + " " + type + (n === 1 ? "" : "s");
    const period = `${s.start}  /  ${s.end}`;
    doc.setProperties({ title: "Khata statement " + period, author: "Khata" });
    doc.setFont("helvetica", "bold").setFontSize(25).text("Account statement", margin, 96);
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(86)
        .text(`All wallets    /    ${count(s.entries.length, "transaction")}    /    ${count(s.transfers.length, "transfer")}`, margin, 116);
    doc.setFillColor(20, 20, 20).roundedRect(margin, 134, inner, 72, 8, 8, "F");
    const totals = [s.incomeCents, s.spentCents, s.netCents];
    ["INCOME", "EXPENSES", "NET CHANGE"].forEach((title, i) => {
        const x = margin + 14 + i * inner / 3;
        doc.setTextColor(190).setFont("helvetica", "normal").setFontSize(8).text(title, x, 157);
        const value = money(totals[i]);
        doc.setTextColor(255).setFont("helvetica", "bold").setFontSize(16);
        const size = Math.min(16, (inner / 3 - 23) * 16 / doc.getTextWidth(value));
        doc.setFontSize(size).text(value, x, 184);
    });

    let y = 237;
    function table(title: string, head: string[], body: string[][], sizes: number[]) {
        if (!body.length) return;
        if (y + 72 > height - 48) {
            doc.addPage();
            y = 87;
        }
        doc.setFont("helvetica", "bold").setTextColor(20).setFontSize(13).text(title, margin, y);
        autoTable(doc, {
            head: [head], body, startY: y + 10, rowPageBreak: "avoid",
            margin: { top: 68, bottom: 48, left: margin, right: margin },
            styles: { fontSize: 9, cellPadding: 6, textColor: 30, overflow: "linebreak" },
            headStyles: { fillColor: 35, textColor: 255 },
            alternateRowStyles: { fillColor: 245 },
            columnStyles: Object.fromEntries(sizes.map((size, i) => [
                i, { cellWidth: inner * size / 100, halign: i === sizes.length - 1 ? "right" : "left" },
            ])),
            ...unicodeCells(doc),
            didDrawPage({ cursor }) { if (cursor) y = cursor.y + 28; },
        });
    }

    table("Spending by category", ["Category", "Amount"],
        s.categories.map(c => [c.name, money(c.cents)]), [75, 25]);
    table("Transactions", ["Date", "Wallet", "Category / type", "Description", "Net amount"],
        s.entries.map(r => [
            r.date, r.wallet, r.category, r.note, (r.kind === "income" ? "+" : "") + money(signedCents(r)),
        ]), [14, 17, 19, 28, 22]);
    table("Transfers  /  excluded from income and spending", ["Date", "From", "To", "Amount"],
        s.transfers.map(r => [r.date, r.from, r.to, money(r.amountCents)]), [16, 31, 31, 22]);

    table("Loans and shared bills  /  wallet movements", ["Date", "Type", "Person or bill", "Wallet", "Cash change"],
        s.cash.map(r => [r.date, r.label, r.name, r.wallet, money(r.change)]), [15, 17, 28, 18, 22]);

    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
        doc.setPage(i);
        doc.setTextColor(20).setFont("helvetica", "bold").setFontSize(16).text("Khata", margin, 39);
        doc.setFont("helvetica", "normal").setFontSize(10).text(period, width - margin, 39, { align: "right" });
        doc.setDrawColor(195).line(margin, 51, width - margin, 51);
        doc.setFontSize(8).setTextColor(90).text("Recorded entries only", margin, height - 25);
        doc.text(`${i}  /  ${pages}`, width - margin, height - 25, { align: "right" });
    }
    return doc.output("blob");
}
