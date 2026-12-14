import { readExpenses } from "../../database/queries.ts";
import { fromCents } from "../../domain/money.ts";
import { parseAmount, isDate } from "../../utils/validation.ts";
import type { AccountDb, Category, Expense, Wallet } from "../../database/schema";
import { today } from "../../utils/dates.ts";

const esc = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function parseCsv(input: string): string[][] {
    const text = input.replace(/^\uFEFF/, "");
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else inQuotes = false;
            } else field += ch;
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ",") {
            row.push(field);
            field = "";
        } else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && text[i + 1] === "\n") i++;
            row.push(field);
            field = "";
            rows.push(row);
            row = [];
        } else field += ch;
    }
    if (inQuotes) throw new Error("The CSV contains an unclosed quote.");
    if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const dupKey = (
    date: string,
    amount: number,
    catId: string | null,
    note: string,
    wallet: string | null,
) => `${wallet ?? ""}|${date}|${amount.toFixed(2)}|${catId ?? ""}|${note}`;

async function expenseRows(db: AccountDb) {
    return (await readExpenses(db, null)).reverse().map(row => ({
        spent_on: row.date, amount: fromCents(row.amountCents), category_id: row.categoryId,
        note: row.note, wallet_id: row.walletId,
    }));
}

export async function exportCsv(db: AccountDb) {
    const [cats, exps, wallets] = await Promise.all([
        db.categories.filter((c) => !c.deleted_at).toArray(),
        expenseRows(db),
        db.wallets.filter(w => !w.deleted_at).toArray(),
    ]);
    const name = (id: string | null) =>
        cats.find((c) => c.id === id)?.name ?? "";
    const byId = new Map(wallets.map(w => [w.id, w.name]));
    const includeWallet = exps.some(e => e.wallet_id);
    const lines = ["date,amount,category,note" + (includeWallet ? ",wallet" : "")];
    for (const e of exps) {
        lines.push(
            [
                esc(e.spent_on),
                esc(e.amount.toFixed(2)),
                esc(name(e.category_id)),
                esc(e.note),
                ...(includeWallet ? [esc(byId.get(e.wallet_id ?? "") ?? "Main")] : []),
            ].join(","),
        );
    }
    // BOM so Excel opens it as UTF-8
    return {
        filename: `expenses-${today()}.csv`,
        blob: new Blob(["\uFEFF" + lines.join("\r\n")], {
            type: "text/csv;charset=utf-8",
        }),
        count: exps.length,
    };
}

export async function importCsv(db: AccountDb, text: string) {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error("The file has no data rows.");

    const head = rows[0].map((h) => h.trim().toLowerCase());
    const iDate = head.indexOf("date");
    const iAmt = head.indexOf("amount");
    const iCat = head.indexOf("category");
    const iNote = head.indexOf("note");
    const iWallet = head.indexOf("wallet");
    if (iDate < 0 || iAmt < 0)
        throw new Error(
            'The first row must be a header with at least "date" and "amount".',
        );

    let added = 0,
        dupes = 0,
        invalid = 0,
        newCats = 0;

    await db.transaction("rw", db.expenses, db.categories, db.wallets, db.debts, async () => {
        const t = new Date().toISOString();
        const wallets = await db.wallets.filter(w => !w.deleted_at).toArray();
        const walletIds = new Map(wallets.map(w => [w.name.trim().toLowerCase(), w.id]));
        const walletsToAdd: Wallet[] = [];
        const cats = await db.categories.filter((c) => !c.deleted_at).toArray();
        const byName = new Map(
            cats.map((c) => [c.name.trim().toLowerCase(), c.id]),
        );

        // Duplicates are checked against what's already in the app, so
        // importing the same file twice doesn't double everything.
        const existing = await expenseRows(db);
        const seen = new Set(
            existing.map((e) =>
                dupKey(e.spent_on, e.amount, e.category_id, e.note, e.wallet_id ?? null),
            ),
        );

        const catsToAdd: Category[] = [];
        const expsToAdd: Expense[] = [];

        for (const r of rows.slice(1)) {
            const date = (r[iDate] ?? "").trim();
            const amount = parseAmount(r[iAmt] ?? "");
            if (
                r.length > head.length ||
                !isDate(date) ||
                !Number.isFinite(amount) ||
                amount <= 0
            ) {
                invalid++;
                continue;
            }

            const catName = iCat >= 0 ? (r[iCat] ?? "").trim() : "";
            const lower = catName.toLowerCase();
            let catId: string | null = null;
            if (catName && lower !== "uncategorized") {
                catId = byName.get(lower) ?? null;
                if (!catId) {
                    catId = crypto.randomUUID();
                    byName.set(lower, catId);
                    catsToAdd.push({
                        id: catId,
                        name: catName,
                        color: null,
                        budget: null,
                        created_at: t,
                        updated_at: t,
                        deleted_at: null,
                        dirty: 1,
                    });
                    newCats++;
                }
            }

            const wallet = (r[iWallet] ?? "").trim();
            const key = wallet.toLowerCase();
            let walletId: string | null = null;
            if (key && key !== "main") {
                walletId = walletIds.get(key) ?? null;
                if (!walletId) {
                    walletId = crypto.randomUUID();
                    walletIds.set(key, walletId);
                    walletsToAdd.push({
                        id: walletId, name: wallet, opening_cents: 0,
                        created_at: t, updated_at: t, deleted_at: null, dirty: 1,
                    });
                }
            }
            const note = iNote >= 0 ? (r[iNote] ?? "").trim() : "";
            if (seen.has(dupKey(date, amount, catId, note, walletId))) {
                dupes++;
                continue;
            }

            expsToAdd.push({
                id: crypto.randomUUID(),
                category_id: catId,
                wallet_id: walletId,
                amount,
                note,
                spent_on: date,
                created_at: t,
                updated_at: t,
                deleted_at: null,
                dirty: 1,
            });
            added++;
        }

        if (walletsToAdd.length) await db.wallets.bulkAdd(walletsToAdd);
        if (catsToAdd.length) await db.categories.bulkAdd(catsToAdd);
        if (expsToAdd.length) await db.expenses.bulkAdd(expsToAdd);
    });

    return { added, dupes, invalid, newCats };
}
