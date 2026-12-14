import type { AccountDb } from "../../database/schema";
import { asciiDigits } from "../../domain/money.ts";

export const LOCK_KEY = "app-lock-v1";
export const HIDE_KEY = "hide-amounts";
export const intervals = [1, 5, 15, 30] as const;
export type DeviceKey = { id: string; publicKey: string };
export type Lock = {
    id: string;
    salt: string;
    verifier: string;
    recovery: string;
    minutes: number;
    failed: number;
    retryAt: number;
    device?: DeviceKey;
};

const encode = (text: string) => new TextEncoder().encode(text);
const hex = (data: ArrayBuffer) => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
export const recoveryCode = () => random().toUpperCase().match(/.{4}/g)!.join("-");
const digest = async (code: string) =>
    hex(await crypto.subtle.digest("SHA-256", encode(code.replace(/[-\s]/g, "").toUpperCase())));

async function derive(pin: string, salt: string) {
    const key = await crypto.subtle.importKey("raw", encode(asciiDigits(pin)), "PBKDF2", false, ["deriveBits"]);
    return hex(await crypto.subtle.deriveBits({
        name: "PBKDF2", salt: encode(salt), iterations: 600_000, hash: "SHA-256",
    }, key, 256));
}

export async function makeLock(pin: string, recovery: string, minutes: number): Promise<Lock> {
    if (!/^\d{6}$/.test(asciiDigits(pin))) throw new Error("Choose a six-digit PIN.");
    if (!/^[A-F0-9]{32}$/.test(recovery.replaceAll("-", ""))) throw new Error("Missing recovery code.");
    const salt = random();
    return {
        id: random(), salt, verifier: await derive(pin, salt), recovery: await digest(recovery),
        minutes, failed: 0, retryAt: 0,
    };
}

export async function readLock(db: AccountDb): Promise<Lock | null> {
    const row = await db.meta.get(LOCK_KEY);
    if (!row) return null;
    const lock: Lock = JSON.parse(row.value);
    if (!lock?.id || !lock.salt || !lock.verifier || !lock.recovery || !Number.isFinite(lock.retryAt)
        || !intervals.some(n => n === lock.minutes)) throw new Error("Unable to read app lock.");
    return lock;
}

function write(db: AccountDb, lock: Lock | null) {
    return lock ? db.meta.put({ key: LOCK_KEY, value: JSON.stringify(lock) }) : db.meta.delete(LOCK_KEY);
}

// Do expensive cryptography outside IndexedDB, then check the same lock is
// still active and serialize counters across tabs before granting access.
export async function verify(db: AccountDb, lock: Lock, secret: string, recover = false) {
    if (lock.retryAt > Date.now() && !recover) return false;
    const match = recover ? await digest(secret) === lock.recovery
        : await derive(secret, lock.salt) === lock.verifier;
    return db.transaction("rw", db.meta, async () => {
        const current = await readLock(db);
        if (current?.id !== lock.id || (!recover && current.retryAt > Date.now())) return false;
        if (recover) {
            if (match) await write(db, null);
            return match;
        }
        const failed = match ? 0 : current.failed + 1;
        const retryAt = failed < 5 ? 0 : Date.now() + Math.min(300_000, 30_000 * 2 ** (failed - 5));
        await write(db, { ...current, failed, retryAt });
        return match;
    });
}

export async function configure(db: AccountDb, current: Lock | null, pin: string, next: Lock | null | (() => Promise<Lock>)) {
    if (current && !await verify(db, current, pin)) throw new Error("Incorrect PIN. After five tries, wait before retrying.");
    const updated = typeof next === "function" ? await next() : next;
    await db.transaction("rw", db.meta, async () => {
        const saved = await readLock(db);
        if (saved?.id !== current?.id) throw new Error("App lock changed. Try again.");
        await write(db, updated && { ...updated, id: random(), failed: 0, retryAt: 0 });
    });
}

export async function lockAll(db: AccountDb) {
    await db.transaction("rw", db.meta, async () => {
        const current = await readLock(db);
        if (current) await write(db, { ...current, id: random() });
    });
}
