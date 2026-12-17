import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { openAccountDb } from "../src/database/schema.ts";
import { addCategory, addExpense, addRecurring, updateCategory } from "../src/database/writes.ts";
import { saveDebt, settleDebt } from "../src/database/debts.ts";
import { saveWish, removeWish } from "../src/database/wishlist.ts";
import { readSchedule, readStatement } from "../src/database/statements.ts";
import { annualCost, deleteSubscription, nextRenewal, saveSubscription } from "../src/database/subscriptions.ts";
import { deleteWallet, saveWallet } from "../src/database/wallets.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";
import { renewalCalendar } from "../src/services/renewalCalendar.ts";
import { markRead, unreadAlerts, claimNotifications, reminderPlan } from "../src/features/notifications/alerts.ts";
import { bikramDate } from "../src/utils/region.ts";
import { parseEntry, suggestCategory } from "../src/features/transactions/entry.ts";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

const plan = {
    name: "Internet", amount_cents: 19905, interval_months: 1, first_due: "2024-01-31",
    wallet_id: null, paused: false,
};

test("monthly and quarterly bills preserve the anchor day across shorter months", () => {
    assert.equal(nextRenewal(plan, "2024-02-01"), "2024-02-29");
    assert.equal(nextRenewal(plan, "2024-03-01"), "2024-03-31");
    assert.equal(nextRenewal(plan, "2024-03-31"), "2024-03-31");
    const quarter = { ...plan, interval_months: 3 };
    const annual = { ...plan, interval_months: 12, first_due: "2024-02-29" };
    assert.equal(nextRenewal(quarter, "2024-02-29"), "2024-04-30");
    assert.equal(nextRenewal(annual, "2026-02-28"), "2026-02-28");
    assert.equal(nextRenewal(annual, "2027-03-01"), "2028-02-29");
    assert.equal(annualCost([plan, quarter, annual, { ...plan, paused: true }]), 19905 * 17);
});

test("subscriptions restore with their wallet, never posting ledger entries", async t => {
    const db = await open(t);
    const target = await open(t);
    const wallet_id = await saveWallet(db, "Khalti", 500);
    const id = await saveSubscription(db, { ...plan, wallet_id });
    await assert.rejects(deleteWallet(db, wallet_id), /subscriptions/);
    const backup = JSON.parse(await (await exportJson(db)).blob.text());
    backup.subscriptions.push({ ...backup.subscriptions[0], id: crypto.randomUUID(), interval_months: 0 });
    const result = await importJson(target, JSON.stringify(backup));
    assert.deepEqual([result.added, result.invalid], [2, 1]);
    const rows = await readSchedule(target, "2024-02", "2024-02-01");
    assert.deepEqual(rows.map(r => [r.date, r.wallet]), [["2024-02-29", "Khalti"]]);
    const statement = await readStatement(target, { start: "2024-01-01", end: "2025-01-01" });
    assert.equal(statement.entries.length, 0);
    await saveSubscription(target, { ...plan, paused: true }, id);
    assert.equal((await readSchedule(target, "2024-02", "2024-02-01")).length, 0);
    await deleteSubscription(db, id);
    await deleteWallet(db, wallet_id);
    assert.equal((await readSchedule(db, "2024-02", "2024-02-01")).length, 0);
});

test("budget milestones use recorded cents through today and separate read state for each threshold", async t => {
    const db = await open(t);
    const category_id = await addCategory(db, "Food", "#000000");
    await updateCategory(db, category_id, { budget: 100 });
    const day = "2026-04-02";
    const spend = (amount, spent_on = day) => addExpense(db, { category_id, amount, spent_on });
    await spend(79.99);
    await spend(50, "2026-04-03");
    assert.equal((await unreadAlerts(db, day)).length, 0);
    await spend(0.01);
    const first = await unreadAlerts(db, day);
    assert.equal(first[0].label, "80% of budget reached");
    await markRead(db, first);
    assert.equal((await unreadAlerts(db, day)).length, 0);
    await spend(20);
    assert.equal((await unreadAlerts(db, day))[0].label, "100% of budget reached");
    assert.equal((await unreadAlerts(db, "2026-05-01")).length, 0);
});

test("renewal notifications cross years, require opt-in and are claimed only once per device", async t => {
    const db = await open(t);
    await saveSubscription(db, { ...plan, first_due: "2027-01-02" });
    assert.equal((await unreadAlerts(db, "2026-12-29")).length, 0);
    const alerts = await unreadAlerts(db, "2026-12-30");
    assert.equal(alerts[0].due, "2027-01-02");
    assert.deepEqual(await claimNotifications(db, alerts), []);
    await db.meta.put({ key: "device-alerts", value: "on" });
    const sent = await Promise.all([claimNotifications(db, alerts), claimNotifications(db, alerts)]);
    assert.equal(sent.flat().length, 1);
    await markRead(db, alerts);
    assert.equal((await unreadAlerts(db, "2027-01-02")).length, 0);
    assert.equal((await unreadAlerts(db, "2027-01-30")).length, 1);
});

test("Android schedules private dates for one year and removes paid, dismissed and paused items", async t => {
    const db = await open(t);
    const today = "2025-12-30";
    const schedule = () => reminderPlan(db, today);
    const annual = { ...plan, first_due: "2026-01-02", interval_months: 12 };
    const sub = await saveSubscription(db, annual);
    const debt = await saveDebt(db, { kind: "borrowed", person: "Private", note: "", amount_cents: 2000,
        recorded_on: today, due_on: "2026-01-02", wallet_id: null, category_id: null, parent_id: null, shares: "[]" });
    const wish = await saveWish(db, { name: "Bicycle", price_cents: 9999, saved_cents: 0, priority: "Want",
        target_on: "2026-10-03", wallet_id: null, link: "", note: "", photo: "", cooling: false });
    await addRecurring(db, { kind: "expense", day_of_month: 31, starts_on: "2026-11-01",
        amount: 100, note: "Rent", category_id: null });
    assert.equal(await schedule(), null);
    await db.meta.put({ key: "device-alerts", value: "on" });
    assert.deepEqual(await schedule(), { dates: ["2026-01-02", "2026-10-03", "2026-11-30", "2026-12-31"], time: "09:00" });
    const alerts = await unreadAlerts(db, today);
    await markRead(db, alerts.filter(a => a.title === "Internet"));
    assert.equal((await schedule()).dates[0], "2026-01-02"); // The debt is still due.
    await settleDebt(db, debt, "Private", 2000, today, null);
    await removeWish(db, wish);
    await saveSubscription(db, { ...annual, first_due: "2026-05-01" }, sub);
    assert.equal((await schedule()).dates[0], "2026-05-01");
    await saveSubscription(db, { ...annual, first_due: "2026-05-01", paused: true }, sub);
    assert.deepEqual((await schedule()).dates, ["2026-11-30", "2026-12-31"]);
    await db.meta.put({ key: "device-alerts", value: "off" });
    assert.equal(await schedule(), null);
});

test("renewal calendar escapes service names and writes clamped dates with reminders", () => {
    const file = renewalCalendar([{ ...plan, id: "a", name: "चिया, Cafe;\n" + "ख".repeat(55) },
        { ...plan, id: "b", paused: true }], "2024-01-01");
    assert.equal(file.match(/BEGIN:VEVENT/g).length, 12);
    assert.match(file, /DTSTART:20240229T090000/);
    assert.match(file, /DTSTART:20240331T090000/);
    assert.match(file, /TRIGGER:-P3D/);
    assert.ok(file.includes("चिया\\, Cafe\\;\\n"));
    assert.ok(file.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
});

test("Nepali dates and amount input preserve the Gregorian day and note", () => {
    assert.equal(bikramDate("2026-04-14"), "1 Baisakh 2083 BS");
    assert.equal(bikramDate("1580-01-01"), "");
    assert.deepEqual(parseEntry("रु १,२५,०००.५० चिया"), { amount: "1,25,000.50", cents: 12500050, note: "चिया" });
    assert.equal(parseEntry("Rs.250 tea").cents, 25000);
    assert.equal(suggestCategory("चिया", [{ name: "Food", id: "a" }]), "a");
});

test("dismissing a reminder updates the live bell immediately", { timeout: 2000 }, async t => {
    const { liveQuery } = await import("dexie");
    const db = await open(t);
    await saveSubscription(db, plan);
    await new Promise((resolve, reject) => {
        const sub = liveQuery(() => unreadAlerts(db, "2024-01-30")).subscribe({
            next(rows) {
                if (rows.length) markRead(db, rows).catch(reject);
                else resolve();
            },
            error: reject,
        });
        t.after(() => sub.unsubscribe());
    });
});
