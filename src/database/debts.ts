import type { AccountDb, DebtEntry } from "./schema";
import { MAX_CENTS } from "../domain/money.ts";
import { isDate, isUuid } from "../utils/validation.ts";
import { today } from "../utils/dates.ts";

export type Share = { name: string; cents: number };
export type DebtInput = Pick<DebtEntry, "kind" | "person" | "amount_cents" | "recorded_on" |
    "due_on" | "note" | "wallet_id" | "category_id" | "shares" | "parent_id">;

const amountOK = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= MAX_CENTS;
const personOK = (s: string) => typeof s === "string" && s.trim() === s && s.length > 0 && s.length <= 80;

// Divide integer cents, distributing spare cents one at a time starting with the user.
export function equalShares(total: number, names: string[]): Share[] {
    const count = names.length + 1;
    const base = Math.floor(total / count);
    return names.map((name, i) => ({ name, cents: base + Number(i + 1 < total % count) }));
}

export function otherShares(row: DebtInput): Share[] {
    return JSON.parse(row.shares);
}

export function ownShare(total: number, parts: Share[]) {
    return parts.reduce((left, p) => left - p.cents, total);
}

function validate(r: DebtInput) {
    if (!["lent", "borrowed", "split", "settlement"].includes(r.kind)) throw new Error("Choose a record type.");
    if (!amountOK(r.amount_cents)) throw new Error("Enter a positive amount.");
    if (!isDate(r.recorded_on) || (r.due_on !== null && (!isDate(r.due_on) || r.due_on < r.recorded_on)))
        throw new Error("Check the dates. The due date cannot be earlier than the entry.");
    if (typeof r.note !== "string" || r.note.length > 300) throw new Error("Check the description.");
    if (r.kind === "settlement" ? !isUuid(r.parent_id) || r.due_on !== null : r.parent_id !== null)
        throw new Error("Invalid payment link.");
    const parts = otherShares(r);
    if (!Array.isArray(parts)) throw new Error("Invalid split.");
    if (r.kind !== "split") {
        if (!personOK(r.person) || parts.length || r.category_id !== null) throw new Error("Enter a name.");
        return;
    }
    if (!r.note.trim()) throw new Error("Give the bill a name.");
    if (!parts.length || parts.length > 30 || parts.some(p => !personOK(p.name)))
        throw new Error("Give every participant a name.");
    if (new Set(parts.map(p => p.name.toLowerCase())).size !== parts.length)
        throw new Error("Use a different name for each person.");
    if (!parts.every(p => amountOK(p.cents)) || ownShare(r.amount_cents, parts) <= 0)
        throw new Error("Everyone, including you, needs a positive share. Check the total.");
    if (r.person !== "" && (!parts.some(p => p.name === r.person) || r.wallet_id !== null))
        throw new Error("Choose who paid.");
}

export function validDebt(row: DebtInput) {
    try {
        validate(row);
        return typeof row.shares === "string" && (row.wallet_id === null || isUuid(row.wallet_id))
            && (row.category_id === null || isUuid(row.category_id));
    } catch { return false; }
}

export function debtDetails(entry: DebtEntry, payments: DebtEntry[]) {
    const split = entry.kind === "split";
    const owedToMe = entry.kind === "lent" || (split && !entry.person);
    const others = otherShares(entry);
    const mine = split ? ownShare(entry.amount_cents, others) : 0;
    const people = split && owedToMe ? others : [{ name: entry.person, cents: split ? mine : entry.amount_cents }];
    const accounts = people.map(p => {
        const paid = payments.reduce((sum, r) => sum + (r.person === p.name ? r.amount_cents : 0), 0);
        return { ...p, paid, remaining: p.cents - paid };
    });
    const outstanding = accounts.reduce((sum, p) => sum + Math.max(0, p.remaining), 0);
    const conflict = accounts.some(p => p.remaining < 0) || payments.some(r => !accounts.some(p => p.name === r.person));
    return { entry, payments, mine, owedToMe, accounts, outstanding, conflict };
}
export type Debt = ReturnType<typeof debtDetails>;

export async function readDebts(db: AccountDb) {
    const rows = await db.debts.orderBy("recorded_on").reverse().filter(r => !r.deleted_at).toArray();
    const groups = new Map<string, DebtEntry[]>();
    for (const row of rows) {
        if (!row.parent_id) continue;
        const group = groups.get(row.parent_id) ?? [];
        group.push(row);
        groups.set(row.parent_id, group);
    }
    return rows.filter(row => !row.parent_id).map(entry => debtDetails(entry, groups.get(entry.id) ?? []));
}

// Personal spending is derived from the original split. Wallets instead use
// the actual payment to the merchant and each subsequent settlement.
export function cashFlows(debts: Debt[]) {
    return debts.flatMap(({ entry, payments, owedToMe }) => {
        const principal = entry.kind === "split" && entry.person ? [] : [{
            row: entry, change: entry.amount_cents * (owedToMe ? -1 : 1),
            label: entry.kind === "split" ? "Bill paid" : owedToMe ? "Lent" : "Borrowed",
        }];
        return [...principal, ...payments.map(row => ({
            row, change: row.amount_cents * (owedToMe ? 1 : -1),
            label: owedToMe ? "Received" : "Repaid",
        }))];
    });
}

async function checkWallet(db: AccountDb, id: string | null) {
    if (id === null) return;
    const wallet = await db.wallets.get(id);
    if (!wallet || wallet.deleted_at) throw new Error("Choose an existing wallet.");
}

async function current(db: AccountDb, id: string) {
    const entry = await db.debts.get(id);
    if (!entry || entry.deleted_at || entry.parent_id) throw new Error("This entry no longer exists.");
    const payments = await db.debts.where("parent_id").equals(id).and(p => !p.deleted_at).toArray();
    return debtDetails(entry, payments);
}

async function insert(db: AccountDb, input: DebtInput) {
    const stamp = new Date().toISOString();
    return db.debts.add({ ...input, id: crypto.randomUUID(), created_at: stamp, updated_at: stamp, deleted_at: null, dirty: 1 });
}

export function saveDebt(db: AccountDb, input: DebtInput, id?: string) {
    return db.transaction("rw", db.debts, db.wallets, db.categories, async () => {
        validate(input);
        if (input.kind === "settlement" || input.recorded_on > today()) throw new Error("Choose today or an earlier date.");
        await checkWallet(db, input.wallet_id);
        if (input.category_id) {
            const c = await db.categories.get(input.category_id);
            if (!c || c.deleted_at) throw new Error("Choose an existing category.");
        }
        if (!id) return insert(db, input);
        const { payments, entry } = await current(db, id);
        if (payments.length || entry.kind !== input.kind) throw new Error("Undo repayments before editing the original entry.");
        await db.debts.update(id, { ...input, updated_at: new Date().toISOString(), dirty: 1 });
        return id;
    });
}

export function settleDebt(db: AccountDb, id: string, person: string, amount_cents: number, recorded_on: string, wallet_id: string | null) {
    return db.transaction("rw", db.debts, db.wallets, async () => {
        const debt = await current(db, id);
        const account = debt.accounts.find(a => a.name === person);
        if (!account || !amountOK(amount_cents) || amount_cents > account.remaining)
            throw new Error("Enter an amount up to the outstanding balance.");
        if (!isDate(recorded_on) || recorded_on < debt.entry.recorded_on || recorded_on > today())
            throw new Error("Choose a payment date from the original entry through today.");
        await checkWallet(db, wallet_id);
        return insert(db, { parent_id: id, person, amount_cents, recorded_on, wallet_id,
            kind: "settlement", shares: "[]", category_id: null, due_on: null, note: "" });
    });
}

export function removeDebtEntry(db: AccountDb, id: string) {
    return db.transaction("rw", db.debts, async () => {
        const row = await db.debts.get(id);
        if (!row || row.deleted_at) return;
        if (!row.parent_id && (await current(db, id)).payments.length)
            throw new Error("Undo repayments before deleting this entry.");
        const stamp = new Date().toISOString();
        await db.debts.update(id, { updated_at: stamp, deleted_at: stamp, dirty: 1 });
    });
}
