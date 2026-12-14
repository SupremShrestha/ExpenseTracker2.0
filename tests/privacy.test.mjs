import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { openAccountDb } from "../src/database/schema.ts";
import { exportJson, importJson } from "../src/services/backup/json.ts";
import { addExpense } from "../src/database/writes.ts";
import { HIDE_KEY, LOCK_KEY, readLock, makeLock, configure, verify, recoveryCode, lockAll } from "../src/features/privacy/lock.ts";

const pin = "319485";

async function open(t) {
    const db = await openAccountDb(crypto.randomUUID());
    t.after(() => db.close());
    return db;
}

async function setup(t) {
    const db = await open(t);
    const code = recoveryCode();
    await configure(db, null, "", await makeLock(pin, code, 5));
    return { db, code, lock: await readLock(db) };
}

test("locks are per account, use independent salts and stay out of backups", async t => {
    const { db, code, lock } = await setup(t);
    const second = await open(t);
    assert.equal(await readLock(second), null);
    assert.notEqual((await makeLock(pin, code, 5)).verifier, lock.verifier);
    const stored = JSON.parse((await db.meta.get(LOCK_KEY)).value);
    assert.notEqual(stored.verifier, pin);
    assert.notEqual(stored.recovery, code);
    assert.equal(stored.pin, undefined);
    await db.meta.put({ key: HIDE_KEY, value: "on" });
    const backup = await (await exportJson(db)).blob.text();
    assert.equal(backup.includes(lock.verifier), false);
    assert.equal(backup.includes(lock.recovery), false);
    await importJson(second, backup);
    assert.equal(await readLock(second), null);
    assert.equal(await second.meta.get(HIDE_KEY), undefined);
    await assert.rejects(makeLock("123", code, 5), /six-digit/);
    assert.equal(await verify(db, lock, "३१९४८५"), true);
});

test("concurrent PIN failures share a persistent cooldown, recovery preserves expenses", async t => {
    const { db, code, lock } = await setup(t);
    await addExpense(db, { amount: 30 });
    await Promise.all(Array.from({ length: 5 }, () => verify(db, lock, "111111")));
    const pending = await readLock(db);
    assert.equal(pending.failed, 5);
    assert.ok(pending.retryAt > Date.now());
    assert.equal(await verify(db, lock, pin), false);
    assert.equal(await verify(db, pending, "incorrect", true), false);
    assert.ok(await readLock(db));
    assert.equal(await verify(db, pending, code.toLowerCase(), true), true);
    assert.equal(await readLock(db), null);
    assert.equal(await db.expenses.count(), 1);
});

test("stale settings cannot change a newer lock and PIN changes retire old recovery codes", async t => {
    const { db, code, lock } = await setup(t);
    await lockAll(db);
    assert.equal(await verify(db, lock, pin), false);
    const current = await readLock(db);
    const replacement = await makeLock("777888", recoveryCode(), 15);
    await assert.rejects(configure(db, current, "123456", replacement), /Incorrect PIN/);
    await configure(db, current, pin, replacement);
    const updated = await readLock(db);
    assert.equal(updated.minutes, 15);
    assert.equal(await verify(db, updated, code, true), false);
    assert.equal(await verify(db, updated, pin), false);
    await configure(db, updated, "777888", null);
    assert.equal(await readLock(db), null);
});

test("unreadable lock settings fail closed", async t => {
    const db = await open(t);
    await db.meta.put({ key: LOCK_KEY, value: "{}" });
    await assert.rejects(readLock(db), /Unable to read/);
});
