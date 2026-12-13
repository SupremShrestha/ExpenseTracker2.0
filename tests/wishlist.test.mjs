import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { saveWallet, readBalances, deleteWallet } from "../src/database/wallets.ts";
import { addGoal, addRecurring, addExpense, addIncome, deleteTransaction, restoreTransaction, updateExpense } from "../src/database/writes.ts";
import { saveSubscription } from "../src/database/subscriptions.ts";
import { saveWish, readWishlist, adjustWish, purchaseWish, removeWish, orderWishes, prices } from "../src/database/wishlist.ts";
import { readPurchasePlan, forecast } from "../src/database/purchasePlan.ts";
import { readSchedule, readStatement } from "../src/database/statements.ts";
import { unreadAlerts } from "../src/features/notifications/alerts.ts";
import { importJson, exportJson } from "../src/services/backup/json.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}
const item = {
    name: "Bicycle", price_cents: 10000, saved_cents: 500, priority: "Want",
    target_on: "2026-12-15", link: "https://example.com/bike", note: "Blue",
    photo: "", wallet_id: null, cooling: false,
};
const date = "2026-12-13";

test("reserving and reordering do not spend money and targets don't enter statements", async t => {
    const db = await open(t);
    const id = await saveWish(db, item);
    const other = await saveWish(db, { ...item, name: "Lock", target_on: null });
    await orderWishes(db, [other, id]);
    await adjustWish(db, id, 175);
    await adjustWish(db, id, -25);
    await assert.rejects(adjustWish(db, id, -651));
    const rows = await readWishlist(db);
    assert.deepEqual(rows.map(w => w.item.id), [other, id]);
    assert.equal(rows[1].item.saved_cents, 650);
    assert.equal((await readBalances(db)).balances.get(null), 0);
    assert.equal((await readStatement(db, { start: date, end: "2026-12-31" })).spentCents, 0);
    assert.equal((await readSchedule(db, "2026-12", date))[0].source, "wishlist");
    assert.equal((await unreadAlerts(db, date))[0].label, "Wishlist target");
    await removeWish(db, id);
    assert.equal((await unreadAlerts(db, date)).length, 0);
});

test("a purchase creates one editable expense and delete/undo reopens and restores the wish", async t => {
    const db = await open(t);
    const wallet = await saveWallet(db, "Cash", 20000);
    const id = await saveWish(db, { ...item, wallet_id: wallet });
    await assert.rejects(deleteWallet(db, wallet), /preferred/);
    await assert.rejects(purchaseWish(db, id, 9999, wallet, "missing", date));
    assert.equal(await db.expenses.count(), 0);
    const buy = () => purchaseWish(db, id, 9999, wallet, null, date);
    const result = await Promise.allSettled([buy(), buy()]);
    assert.equal(result.filter(p => p.status === "fulfilled").length, 1);
    assert.equal(await db.expenses.count(), 1);
    assert.equal((await readBalances(db)).balances.get(wallet), 10001);
    assert.equal((await unreadAlerts(db, date)).length, 0);
    await assert.rejects(adjustWish(db, id, 1));
    await updateExpense(db, id, { amount: 87 });
    assert.equal((await readWishlist(db))[0].payment.amount, 87);
    const removed = await deleteTransaction(db, "expense", id);
    assert.equal((await readWishlist(db))[0].payment, null);
    await restoreTransaction(db, removed);
    assert.equal((await readWishlist(db))[0].payment.amount, 87);
    await removeWish(db, id);
    assert.equal((await readBalances(db)).balances.get(wallet), 11300);
});

test("simulation counts other allocations and 30 days of expenses across a year boundary", async t => {
    const db = await open(t);
    const id = await saveWish(db, item);
    await saveWish(db, { ...item, saved_cents: 800 });
    await addGoal(db, { name: "Trip", target: 500, saved: 25, deadline: null });
    await addIncome(db, { amount: 300, received_on: "2026-09-05", note: "Pay" });
    await addExpense(db, { amount: 15, spent_on: "2026-11-30" });
    await addIncome(db, { amount: 500, received_on: "2027-01-01", note: "Future" });
    await addExpense(db, { amount: 5, spent_on: "2027-01-11" });
    await addExpense(db, { amount: 10, spent_on: "2027-01-12" });
    await addRecurring(db, { kind: "expense", amount: 25, note: "Rent", category_id: null,
        starts_on: "2026-12-01", day_of_month: 28 });
    await saveSubscription(db, { name: "Music", first_due: "2027-01-03", interval_months: 1,
        amount_cents: 1234, paused: false, wallet_id: null });
    const plan = await readPurchasePlan(db, id, date);
    assert.equal(plan.end, "2027-01-11");
    assert.equal(plan.total, 28500);
    assert.equal(plan.reserved, 3300);
    assert.equal(plan.commitments, 4234);
    assert.equal(plan.average, 9500);
    assert.deepEqual(forecast(10501, 500, 9500, date, "2027-03-13"),
        { months: 2, required: 3334, remaining: 10001 });
    assert.equal(forecast(2000, 0, 0, date, null).months, null);
    assert.equal(forecast(2000, 2100, 0, date, null).months, 0);
});

test("price edits, images and purchased links survive backups and untrusted links are rejected", async t => {
    const db = await open(t);
    const other = await open(t);
    const id = await saveWish(db, item);
    await saveWish(db, { ...item, price_cents: 8900, photo: "data:image/jpeg;base64,AAAA" }, await db.wishlist.get(id));
    await purchaseWish(db, id, 8500, null, null, date);
    const backup = JSON.parse(await (await exportJson(db)).blob.text());
    backup.wishlist.push({ ...backup.wishlist[0], id: crypto.randomUUID(), link: "javascript:bad" });
    assert.equal((await importJson(other, JSON.stringify(backup))).invalid, 1);
    const [row] = await readWishlist(other);
    assert.equal(row.payment.amount, 85);
    assert.equal(row.item.photo, "data:image/jpeg;base64,AAAA");
    assert.deepEqual(prices(row.item).map(p => p.cents), [10000, 8900]);
    await assert.rejects(saveWish(db, { ...item, price_cents: -1 }));
    await assert.rejects(saveWish(db, { ...item, target_on: "2026-02-30" }));
    await assert.rejects(saveWish(db, { ...item, photo: "data:image/svg+xml;base64,AAAA" }));
});

test("optional waiting period is enforced at the purchase boundary", async t => {
    const db = await open(t);
    const id = await saveWish(db, { ...item, cooling: true });
    await assert.rejects(purchaseWish(db, id, 5500, null, null, date), /waiting/);
    await db.wishlist.update(id, { created_at: new Date(Date.now() - 48 * 3600000).toISOString() });
    await purchaseWish(db, id, 5500, null, null, date);
    assert.equal(await db.expenses.count(), 1);
});
