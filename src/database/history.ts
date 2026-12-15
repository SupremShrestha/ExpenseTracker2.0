import type { AccountDb, Expense, Income, Revision } from "./schema";
import { fromCents, MAX_CENTS, toCents } from "../domain/money.ts";
import { isDate, isTimestamp, isUuid } from "../utils/validation.ts";
import { writeReceipt } from "./receipts.ts";

type Row = Expense | Income;
export type Identity = { kind: Revision["kind"]; id: string };

export function snapshot(row: Row) {
    return {
        date: "spent_on" in row ? row.spent_on : row.received_on,
        amountCents: toCents(row.amount), note: row.note,
        walletId: row.wallet_id ?? null, categoryId: "category_id" in row ? row.category_id : null,
        deleted: !!row.deleted_at,
    };
}
export type Snapshot = ReturnType<typeof snapshot>;

function validSnapshot(value: Snapshot, kind: Revision["kind"]) {
    return value && isDate(value.date) && typeof value.note === "string" && typeof value.deleted === "boolean"
        && Number.isSafeInteger(value.amountCents) && value.amountCents >= 0 && value.amountCents <= MAX_CENTS
        && (value.walletId === null || isUuid(value.walletId))
        && (value.categoryId === null || (kind === "expense" && isUuid(value.categoryId)));
}

export function validRevision(row: Revision) {
    try {
        return isUuid(row.transaction_id) && ["income", "expense"].includes(row.kind)
            && ["edit", "delete", "restore", "revert", "category", "import", "purchase"].includes(row.action)
            && [null, "added", "removed", "replaced"].includes(row.receipt_change)
            && typeof row.previous === "string" && typeof row.next === "string"
            && validSnapshot(JSON.parse(row.previous), row.kind) && validSnapshot(JSON.parse(row.next), row.kind);
    } catch { return false; }
}

// Keep a new edit later than its predecessor even on a coarse or frozen clock.
export const nextTime = (row: Row) => new Date(Math.max(Date.now(), (Date.parse(row.updated_at) || 0) + 1)).toISOString();

// Always called inside the transaction which writes the parent entry. Never
// archive receipt images or sync metadata with the financial field snapshots.
export async function recordChange(db: AccountDb, before: Row, after: Row, action: Revision["action"],
    receipt: Revision["receipt_change"] = null) {
    const previous = JSON.stringify(snapshot(before));
    const next = JSON.stringify(snapshot(after));
    if (previous === next && !receipt) return;
    const at = after.updated_at;
    await db.history.add({
        id: crypto.randomUUID(), kind: "spent_on" in before ? "expense" : "income",
        transaction_id: before.id, action, previous, next, receipt_change: receipt,
        created_at: at, updated_at: at, deleted_at: null, dirty: 1,
    });
}

export async function readHistory(db: AccountDb, filter?: Identity) {
    const rows = filter
        ? await db.history.where("[kind+transaction_id]").equals([filter.kind, filter.id]).toArray()
        : await db.history.orderBy("created_at").toArray();
    return rows.filter(r => !r.deleted_at && validRevision(r))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .map(row => ({ ...row, before: JSON.parse(row.previous) as Snapshot, after: JSON.parse(row.next) as Snapshot }));
}

export async function readBin(db: AccountDb) {
    const [expenses, income] = await Promise.all([
        db.expenses.orderBy("deleted_at").toArray(), db.income.orderBy("deleted_at").toArray(),
    ]);
    return [...expenses, ...income].filter(row => isTimestamp(row.deleted_at))
        .sort((a, b) => Date.parse(b.deleted_at!) - Date.parse(a.deleted_at!))
        .map(row => ({
            id: row.id, kind: "spent_on" in row ? "expense" as const : "income" as const,
            deletedAt: row.deleted_at!, value: snapshot(row),
        }));
}

export type Target = Identity & ({ revision: string } | { deletedAt: string });
const changed = "This transaction changed. Close the preview and review the latest version.";

async function resolve(db: AccountDb, target: Target) {
    const row = await (target.kind === "expense" ? db.expenses : db.income).get(target.id);
    if (!row) throw new Error("This transaction is unavailable on this device.");
    const current = snapshot(row);
    let desired = current;
    if ("revision" in target) {
        if (row.deleted_at) throw new Error("Restore this transaction from the recycle bin first.");
        const revision = await db.history.get(target.revision);
        if (!revision || revision.deleted_at || revision.kind !== target.kind ||
            revision.transaction_id !== row.id || !validRevision(revision)) throw new Error(changed);
        desired = JSON.parse(revision.previous);
    } else if (!row.deleted_at || Date.parse(row.deleted_at) !== Date.parse(target.deletedAt)) {
        throw new Error(changed);
    }

    const wallet = desired.walletId && await db.wallets.get(desired.walletId);
    const category = desired.categoryId && await db.categories.get(desired.categoryId);
    const result = {
        ...desired, deleted: false,
        walletId: wallet && !wallet.deleted_at ? wallet.id : null,
        categoryId: category && !category.deleted_at ? category.id : null,
    };
    const preview = {
        target, current, result, updatedAt: Date.parse(row.updated_at),
        missingWallet: desired.walletId !== result.walletId, missingCategory: desired.categoryId !== result.categoryId,
    };
    return { row, preview };
}

function tables(db: AccountDb) {
    return [db.expenses, db.income, db.history, db.wallets, db.categories, db.receipts];
}

export function previewRecovery(db: AccountDb, target: Target) {
    return db.transaction("r", tables(db), async () => (await resolve(db, target)).preview);
}
export type Recovery = Awaited<ReturnType<typeof previewRecovery>>;

async function apply(db: AccountDb, row: Row, result: Snapshot, receipt?: string) {
    const timestamp = nextTime(row);
    const common = { wallet_id: result.walletId, note: result.note, amount: fromCents(result.amountCents),
        updated_at: timestamp, deleted_at: null, dirty: 1 as const };
    let restoredPhoto = false;
    if ("spent_on" in row) {
        const after = { ...row, ...common, spent_on: result.date, category_id: result.categoryId };
        if (receipt && row.deleted_at) {
            const image = await db.receipts.get(row.id);
            if (image?.deleted_at && Date.parse(image.deleted_at) === Date.parse(row.deleted_at)) {
                await writeReceipt(db, row.id, receipt, timestamp);
                restoredPhoto = true;
            }
        }
        await db.expenses.put(after);
        await recordChange(db, row, after, row.deleted_at ? "restore" : "revert", restoredPhoto ? "added" : null);
    } else {
        const after = { ...row, ...common, received_on: result.date };
        await db.income.put(after);
        await recordChange(db, row, after, row.deleted_at ? "restore" : "revert");
    }
}

export function recover(db: AccountDb, expected: Recovery) {
    return db.transaction("rw", tables(db), async () => {
        const { preview, row } = await resolve(db, expected.target);
        // Recheck both the entry and the fallback wallet/category in this write transaction.
        if (JSON.stringify(preview) !== JSON.stringify(expected)) throw new Error(changed);
        if (JSON.stringify(preview.current) === JSON.stringify(preview.result))
            throw new Error("This version already matches the transaction.");
        await apply(db, row, preview.result);
    });
}

export type Deletion = Identity & { deletedAt: string; receipt?: string };

export function restoreTransaction(db: AccountDb, deletion: Deletion) {
    return db.transaction("rw", tables(db), async () => {
        const { kind, id, deletedAt } = deletion;
        const row = await (kind === "income" ? db.income : db.expenses).get(id);
        if (!row?.deleted_at || Date.parse(row.deleted_at) !== Date.parse(deletedAt)
            || Date.parse(row.updated_at) !== Date.parse(deletedAt)) return false;
        const { preview } = await resolve(db, { kind, id, deletedAt });
        if (preview.missingCategory || preview.missingWallet) return false;
        await apply(db, row, preview.result, deletion.receipt);
        return true;
    });
}
