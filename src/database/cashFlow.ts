import type { AccountDb } from "./schema";
import { projectCash, type Horizon, type Movement } from "../domain/cashFlow.ts";
import { addDays } from "../utils/dates.ts";
import { toCents } from "../domain/money.ts";
import { signedCents } from "../domain/transactions.ts";
import { readBalances } from "./wallets.ts";
import { cashFlows, readDebts } from "./debts.ts";
import { readGoals, readTransactions } from "./queries.ts";
import { readWishlist } from "./wishlist.ts";
import { readScheduledCash } from "./statements.ts";

// Take one read snapshot so a sync posting a recurring entry cannot count both
// the scheduled occurrence and the posted transaction, or miss both.
export function readCashFlow(db: AccountDb, today: string, days: Horizon, excludeWish?: string) {
    const end = addDays(today, days - 1);
    const start = addDays(today, 1);
    return db.transaction("r", [db.wallets, db.expenses, db.income, db.transfers, db.debts,
        db.goals, db.wishlist, db.recurring, db.subscriptions, db.categories], async () => {
        const [{ balances, wallets }, rows, transfers, debts, goals, wishes] = await Promise.all([
            readBalances(db, today), readTransactions(db, { start, end }),
            db.transfers.where("transferred_on").between(start, end, true, true).toArray(),
            readDebts(db), readGoals(db), readWishlist(db),
        ]);
        const scheduled = await readScheduledCash(db, { start: today, end }, debts, true);
        const movements: Movement[] = [];
        for (const row of rows) {
            if (row.splitId) continue; // A personal share is not a wallet debit.
            movements.push({ kind: "payment", date: row.date, walletId: row.walletId,
                title: row.note || (row.kind === "income" ? "Income" : "Expense"),
                source: "Recorded", change: signedCents(row) });
        }
        for (const { row, label, change } of cashFlows(debts)) {
            if (row.recorded_on < start || row.recorded_on > end) continue;
            movements.push({ kind: "payment", date: row.recorded_on, walletId: row.wallet_id,
                title: row.person || row.note, source: label, change });
        }
        for (const row of scheduled) {
            movements.push({ kind: "payment", date: row.date, walletId: row.walletId,
                title: row.note || row.category, source: row.source === "recurring" ? "Recurring" : row.category,
                change: row.kind === "income" ? row.amountCents : -row.amountCents });
        }
        for (const transfer of transfers) {
            if (!transfer.deleted_at) movements.push({ kind: "transfer", date: transfer.transferred_on,
                walletId: transfer.from_wallet_id, to: transfer.to_wallet_id, amountCents: transfer.amount_cents });
        }
        const reserved = goals.reduce((sum, g) => sum + toCents(g.saved), 0)
            + wishes.reduce((sum, w) => sum + (!w.payment && w.item.id !== excludeWish ? w.item.saved_cents : 0), 0);
        const names = new Map(wallets.map(w => [w.id, w.name]));
        return projectCash(today, days, balances, names, movements, reserved);
    });
}
