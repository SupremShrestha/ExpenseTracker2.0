import { validBudget } from "../../database/budgets.ts";
import { recordChange, validRevision } from "../../database/history.ts";
import { validPhoto } from "../../database/receipts.ts";
import { validDebt } from "../../database/debts.ts";
import { validWish } from "../../database/wishlist.ts";
import { validSubscription } from "../../database/subscriptions.ts";
import { MAX_CENTS } from "../../domain/money.ts";
import type { Table } from "dexie";
import { isDate, isMoney, isTimestamp, isUuid, restoredBudget } from "../../utils/validation.ts";
import type { AccountDb } from "../../database/schema";
import { today } from "../../utils/dates.ts";

const isStr = (s: unknown) => typeof s === "string";
type SetDef = {
    key: string;
    deleted?: boolean;
    table: Table<any, string>;
    valid: (r: any) => boolean;
    fix: (r: any) => any;
};

const liveSets = (db: AccountDb): SetDef[] => [
    {
        key: "monthly_budgets",
        table: db.budgets as unknown as Table<any, string>,
        valid: validBudget, fix: r => r,
    },
    {
        key: "wallets",
        table: db.wallets as unknown as Table<any, string>,
        valid: r => isStr(r.name) && !!r.name.trim() && r.name.trim().toLowerCase() !== "main"
            && Number.isSafeInteger(r.opening_cents) && Math.abs(r.opening_cents) <= MAX_CENTS,
        fix: r => r,
    },
    {
        key: "debts",
        table: db.debts as unknown as Table<any, string>,
        valid: validDebt,
        fix: r => r,
    },
    {
        key: "wishlist",
        table: db.wishlist as unknown as Table<any, string>,
        valid: validWish,
        fix: r => ({ ...r, wallet_id: r.wallet_id ?? null }),
    },
    {
        key: "subscriptions",
        table: db.subscriptions as unknown as Table<any, string>,
        valid: validSubscription,
        fix: r => ({ ...r, wallet_id: r.wallet_id ?? null }),
    },
    {
        key: "transfers",
        table: db.transfers as unknown as Table<any, string>,
        valid: r => isDate(r.transferred_on) && Number.isSafeInteger(r.amount_cents)
            && r.amount_cents > 0 && r.amount_cents <= MAX_CENTS
            && (r.from_wallet_id === null || isUuid(r.from_wallet_id))
            && (r.to_wallet_id === null || isUuid(r.to_wallet_id))
            && r.from_wallet_id !== r.to_wallet_id,
        fix: r => r,
    },
    {
        key: "categories",
        table: db.categories as unknown as Table<any, string>,
        valid: (r) => isStr(r.name) && !Number.isNaN(restoredBudget(r.budget)),
        fix: (r) => ({
            ...r,
            color: r.color ?? null,
            budget: restoredBudget(r.budget),
        }),
    },
    {
        key: "recurring",
        table: db.recurring as unknown as Table<any, string>,
        valid: (r) =>
            isMoney(r.amount) &&
            Number.isInteger(r.day_of_month) &&
            r.day_of_month >= 1 &&
            r.day_of_month <= 31 &&
            isDate(r.starts_on),
        fix: (r) => ({
            ...r,
            note: r.note ?? "",
            category_id: r.category_id ?? null,
            kind: r.kind === "income" ? "income" : "expense",
        }),
    },
    {
        key: "income",
        table: db.income as unknown as Table<any, string>,
        valid: (r) => isMoney(r.amount) && isDate(r.received_on),
        fix: (r) => ({ ...r, note: r.note ?? "" }),
    },
    {
        key: "goals",
        table: db.goals as unknown as Table<any, string>,
        valid: (r) =>
            isStr(r.name) &&
            isMoney(r.target) &&
            r.target > 0 &&
            isMoney(r.saved) &&
            (r.deadline == null || isDate(r.deadline)),
        fix: (r) => ({ ...r, deadline: r.deadline ?? null }),
    },
    {
        key: "expenses",
        table: db.expenses as unknown as Table<any, string>,
        valid: (r) => isMoney(r.amount) && isDate(r.spent_on),
        fix: (r) => ({
            ...r,
            note: r.note ?? "",
            category_id: r.category_id ?? null,
        }),
    },
    {
        key: "receipts",
        table: db.receipts as unknown as Table<any, string>,
        valid: r => validPhoto(r.photo),
        fix: r => r,
    },
];

function backupSets(db: AccountDb, history: boolean): SetDef[] {
    const sets = liveSets(db);
    if (!history) return sets;
    const bin = sets.filter(s => s.key === "expenses" || s.key === "income")
        .map(s => ({ ...s, key: "deleted_" + s.key, deleted: true }));
    return [...sets, ...bin, {
        key: "transaction_history",
        table: db.history as unknown as Table<any, string>,
        valid: validRevision, fix: r => r,
    }];
}

const strip = (rows: any[]) =>
    rows.map((r) => {
        const o = { ...r };
        delete o.dirty;
        return o;
    });

export async function exportJson(db: AccountDb, history = false) {
    const out: Record<string, unknown> = {
        app: "expense-tracker",
        version: 1,
        exported_at: new Date().toISOString(),
    };
    let count = 0;
    const expenses = new Set<string>();
    for (const s of backupSets(db, history)) {
        const rows = await s.table.filter(r => s.deleted ? !!r.deleted_at :
            !r.deleted_at && (s.key !== "receipts" || expenses.has(r.id))).toArray();
        if (s.key === "expenses") for (const row of rows) expenses.add(row.id);
        out[s.key] = strip(rows);
        count += rows.length;
    }
    return {
        filename: `expense-tracker-backup-${today()}.json`,
        blob: new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }),
        count,
    };
}

export async function importJson(db: AccountDb, text: string) {
    let data: any;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error("That file is not valid JSON.");
    }
    if (!data || data.app !== "expense-tracker" || data.version !== 1)
        throw new Error("This is not an Expense Tracker backup file.");

    let added = 0,
        updated = 0,
        current = 0,
        invalid = 0;

    await db.transaction("rw", db.tables, async () => {
        const walletIds = new Set(await db.wallets.filter(w => !w.deleted_at).primaryKeys());
        for (const s of backupSets(db, true)) {
            const rows: any[] = Array.isArray(data[s.key]) ? data[s.key] : [];
            for (const raw of rows) {
                if (
                    !raw ||
                    (s.key !== "monthly_budgets" && !isUuid(raw.id)) ||
                    (raw.wallet_id != null && !isUuid(raw.wallet_id)) ||
                    (raw.category_id != null && !isUuid(raw.category_id)) ||
                    !isTimestamp(raw.updated_at) ||
                    (s.deleted && !isTimestamp(raw.deleted_at)) ||
                    (raw.created_at != null && !isTimestamp(raw.created_at)) ||
                    (raw.note != null && !isStr(raw.note)) ||
                    (s.key === "transfers" && [raw.from_wallet_id, raw.to_wallet_id]
                        .some(id => id !== null && !walletIds.has(id))) ||
                    !s.valid(raw)
                ) {
                    invalid++;
                    continue;
                }
                if (s.key === "receipts") {
                    const expense = await db.expenses.get(raw.id);
                    if (!expense || expense.deleted_at) {
                        invalid++;
                        continue;
                    }
                }
                const local: any = await s.table.get(raw.id);
                // An optional bin in a backup may populate a missing record,
                // but must never delete an existing transaction on restore.
                if (local && (s.deleted || s.key === "transaction_history")) {
                    current++;
                    continue;
                }
                // Keep whichever version is newer, so a restore never overwrites newer edits
                if (
                    local &&
                    Date.parse(local.updated_at) >= Date.parse(raw.updated_at)
                ) {
                    current++;
                    continue;
                }
                const row = s.fix({
                    ...raw,
                    created_at: raw.created_at ?? raw.updated_at,
                    deleted_at: s.deleted ? raw.deleted_at : null,
                    // A device restoring offline may not have pulled a live
                    // copy yet. Never send an archived deletion to the server.
                    dirty: s.deleted ? 0 : 1,
                });
                if (s.key === "wallets") walletIds.add(row.id);
                if (!s.deleted && row.wallet_id != null && !walletIds.has(row.wallet_id)) row.wallet_id = null;
                if (local && (s.key === "expenses" || s.key === "income"))
                    await recordChange(db, local, row, "import");
                await s.table.put(row);
                if (local) updated++;
                else added++;
            }
        }
    });

    return { added, updated, current, invalid };
}
