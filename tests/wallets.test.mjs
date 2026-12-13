import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { readTransactions } from "../src/database/queries.ts";
import { addTransfer, deleteTransfer, deleteWallet, readBalances, saveWallet } from "../src/database/wallets.ts";
import { addExpense, addRecurring, saveTransaction, deleteTransaction } from "../src/database/writes.ts";
import { parseCents, toCents, MAX_CENTS } from "../src/domain/money.ts";
import { summarize } from "../src/domain/transactions.ts";
import { selectActivity } from "../src/features/transactions/selectActivity.ts";
import { exportCsv, importCsv } from "../src/services/backup/csv.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";
import { generateRecurring } from "../src/services/recurringLogic.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const transfer = {
    from_wallet_id: null, amount_cents: 25, transferred_on: "2024-05-01",
};
const entry = {
    date: "2024-05-01", note: "Tea", kind: "expense", amountCents: 10, categoryId: null, walletId: null,
};

test("money uses integer cents with decimal rounding at storage boundaries", () => {
    assert.equal(parseCents("1.005"), 101);
    assert.equal(parseCents("9,99,999.99"), 99999999);
    assert.equal(parseCents("999999999999.99"), MAX_CENTS);
    assert.equal(toCents(-1.005), -101);
    assert.ok(Number.isNaN(parseCents("999999999999.995")));
});

test("merged history separates matching IDs and uncategorized expenses from income", async t => {
    const db = await open(t);
    const base = { id: "same", note: "Coffee", amount: 0.10, dirty: 1, category_id: null };
    await db.expenses.add({ ...base, spent_on: entry.date, created_at: "2024-05-01T12:00:00Z" });
    await db.income.add({ ...base, received_on: entry.date, created_at: "2024-05-01T13:00:00Z" });
    await saveTransaction(db, { ...entry, date: "2024-04-01", kind: "income" });
    const rows = await readTransactions(db, "2024-05");
    assert.deepEqual(rows.map(r => r.kind), ["income", "expense"]);
    assert.equal(rows[1].walletId, null);
    assert.equal(summarize(rows).netCents, 0);
    const filtered = selectActivity(rows, () => "Uncategorized", {
        kind: "all", search: "coffee", category: "none", minCents: 10, maxCents: 10,
    });
    assert.deepEqual(filtered.shown, [rows[1]]);
    await deleteTransaction(db, "income", "same");
    assert.deepEqual((await readTransactions(db, null)).map(r => r.kind), ["expense", "income"]);
});

test("wallet transfers conserve totals and removal respects linked history", async t => {
    const db = await open(t);
    const cash = await saveWallet(db, "Cash", -100);
    await assert.rejects(saveWallet(db, " CASH ", 10), /different wallet name/);
    await assert.rejects(addTransfer(db, { ...transfer, to_wallet_id: null }), /different wallets/);
    const id = await addTransfer(db, { ...transfer, to_wallet_id: cash });
    await assert.rejects(deleteWallet(db, cash), /transfers/);
    assert.deepEqual((await readBalances(db)).balances, new Map([[null, -25], [cash, -75]]));
    assert.equal((await readTransactions(db, null)).length, 0);
    await deleteTransfer(db, id);
    await saveTransaction(db, { ...entry, walletId: cash });
    await assert.rejects(deleteWallet(db, cash), /entries/);
    const [row] = await readTransactions(db, null);
    await saveTransaction(db, { ...row, walletId: null });
    await deleteWallet(db, cash);
    assert.deepEqual((await readBalances(db)).balances, new Map([[null, -10]]));
});

test("wallet balances, transfers and recurring income survive a full restore", async t => {
    const source = await open(t);
    const target = await open(t);
    const bank = await saveWallet(source, "Bank", 500);
    await addTransfer(source, { ...transfer, to_wallet_id: bank });
    await addRecurring(source, {
        wallet_id: bank, kind: "income", day_of_month: 1, starts_on: entry.date,
        amount: 0.30, note: "Refund", category_id: null,
    });
    await generateRecurring(source, entry.date);
    await saveTransaction(source, { ...entry, walletId: bank });
    const text = await (await exportJson(source)).blob.text();
    assert.equal((await importJson(target, text)).added, 5);
    assert.equal((await importJson(target, text)).current, 5);
    assert.equal(await generateRecurring(target, entry.date), 0);
    assert.deepEqual((await readBalances(target)).balances, new Map([[null, -25], [bank, 545]]));
    assert.equal((await readTransactions(target, null)).every(row => row.walletId === bank), true);
});

test("CSV distinguishes identical expenses in different wallets and accepts old headers", async t => {
    const source = await open(t);
    const target = await open(t);
    const wallet = await saveWallet(source, 'Cash, "Trip"', 500);
    await addExpense(source, { amount: 0.10, note: "Tea", spent_on: entry.date });
    await saveTransaction(source, { ...entry, walletId: wallet });
    const text = await (await exportCsv(source)).blob.text();
    assert.equal((await importCsv(target, text)).added, 2);
    assert.equal((await importCsv(target, text)).dupes, 2);
    assert.equal((await importCsv(target, "date,amount,note\n2024-05-01,0.10,Tea")).dupes, 1);
    const [cash] = await target.wallets.toArray();
    assert.equal(cash.name, 'Cash, "Trip"');
    assert.deepEqual((await readBalances(target)).balances, new Map([[null, -10], [cash.id, -10]]));
});
