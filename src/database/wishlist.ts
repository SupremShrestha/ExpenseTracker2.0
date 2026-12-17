import { recordChange, nextTime } from "./history.ts";
import type { AccountDb, Wish } from "./schema";
import type { DateRange } from "./queries";
import { fromCents, MAX_CENTS } from "../domain/money.ts";
import { isDate, isTimestamp } from "../utils/validation.ts";

export type WishInput = Pick<Wish, "name" | "price_cents" | "saved_cents" | "priority" |
    "target_on" | "wallet_id" | "note" | "link" | "photo" | "cooling">;
export const priorities = ["Essential", "Want", "Luxury"] as const;
const cents = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_CENTS;

export function productLink(link: string) {
    if (!link) return "";
    try {
        const url = new URL(link);
        return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
}

function validate(w: WishInput) {
    if (typeof w.name !== "string" || !w.name.trim() || w.name.length > 100) throw new Error("Enter an item name.");
    if (!cents(w.price_cents) || !w.price_cents) throw new Error("Enter a price of at least 0.01.");
    if (!cents(w.saved_cents)) throw new Error("Check the amount saved.");
    if (w.target_on !== null && !isDate(w.target_on)) throw new Error("Choose a valid target date.");
    if (!priorities.includes(w.priority) || typeof w.cooling !== "boolean" ||
        typeof w.note !== "string" || w.note.length > 1000) throw new Error("Check the item details.");
    if (typeof w.link !== "string" || w.link.length > 2048 || (w.link && !productLink(w.link)))
        throw new Error("Enter a product link starting with https:// or http://.");
    if (typeof w.photo !== "string" || w.photo.length > 65000 ||
        (w.photo && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(w.photo)))
        throw new Error("Choose a smaller photo.");
}

export type Price = { at: string; cents: number };
export function prices(w: Wish): Price[] {
    return JSON.parse(w.price_log);
}

export function validWish(w: Wish) {
    try {
        validate(w);
        const log = prices(w);
        return typeof w.price_log === "string" && w.price_log.length <= 10000 &&
            Number.isInteger(w.position) && w.position >= 0 && w.position <= 2147483647 &&
            Array.isArray(log) && log.every(p => isTimestamp(p.at) && cents(p.cents) && p.cents > 0);
    } catch { return false; }
}

// A purchase is the expense itself. Its stable ID also prevents duplicate rows
// when a purchase is recorded offline on two devices and later synchronized.
export async function readWishlist(db: AccountDb, range?: DateRange) {
    return db.transaction("r", db.wishlist, db.expenses, async () => {
        const list = range ? db.wishlist.where("target_on").between(range.start, range.end, true, true)
            : db.wishlist.toCollection();
        const items = await list.and(w => !w.deleted_at).sortBy("position");
        const payments = await db.expenses.bulkGet(items.map(w => w.id));
        return items.map((item, i) => {
            const payment = payments[i];
            return { item, payment: payment && !payment.deleted_at ? payment : null };
        });
    });
}

async function active(db: AccountDb, id: string) {
    const item = await db.wishlist.get(id);
    if (!item || item.deleted_at) throw new Error("This item has been removed.");
    const payment = await db.expenses.get(id);
    if (payment && !payment.deleted_at) throw new Error("This item has already been purchased.");
    return item;
}

async function checkWallet(db: AccountDb, id: string | null) {
    if (id === null) return;
    const wallet = await db.wallets.get(id);
    if (!wallet || wallet.deleted_at) throw new Error("Choose an existing wallet.");
}

function changed() {
    return { dirty: 1 as const, updated_at: new Date().toISOString() };
}

export function saveWish(db: AccountDb, input: WishInput, original?: Wish) {
    return db.transaction("rw", [db.wishlist, db.expenses, db.wallets], async () => {
        validate(input);
        await checkWallet(db, input.wallet_id);
        const item = original && await active(db, original.id);
        if (item && original && Date.parse(item.updated_at) !== Date.parse(original.updated_at))
            throw new Error("This item changed. Reopen it to see the latest details.");
        const stamp = changed();
        const log = item ? prices(item) : [];
        if (item?.price_cents !== input.price_cents) log.push({ at: stamp.updated_at, cents: input.price_cents });
        const data = { ...input, name: input.name.trim(), price_log: JSON.stringify(log.slice(-100)), ...stamp };
        if (item) {
            await db.wishlist.update(item.id, data);
            return item.id;
        }
        const last = await db.wishlist.orderBy("position").last();
        return db.wishlist.add({ ...data, id: crypto.randomUUID(), created_at: stamp.updated_at,
            position: (last?.position ?? -1) + 1, deleted_at: null });
    });
}

export function adjustWish(db: AccountDb, id: string, delta: number) {
    return db.transaction("rw", db.wishlist, db.expenses, async () => {
        const item = await active(db, id);
        const saved_cents = item.saved_cents + delta;
        if (!Number.isSafeInteger(delta) || !delta || !cents(saved_cents))
            throw new Error("Check the amount. You can only take out what you saved.");
        await db.wishlist.update(id, { saved_cents, ...changed() });
    });
}

export function removeWish(db: AccountDb, id: string) {
    const stamp = changed();
    return db.wishlist.update(id, { ...stamp, deleted_at: stamp.updated_at });
}

export function orderWishes(db: AccountDb, ids: string[]) {
    return db.transaction("rw", db.wishlist, async () => {
        const items = await db.wishlist.bulkGet(ids);
        for (const [position, item] of items.entries()) {
            if (item && !item.deleted_at && item.position !== position)
                await db.wishlist.update(item.id, { position, ...changed() });
        }
    });
}

export const cooldownEnd = (w: Wish) => w.cooling ? Date.parse(w.created_at) + 48 * 3600000 : 0;

export function purchaseWish(db: AccountDb, id: string, price: number, wallet: string | null,
    category: string | null, date: string) {
    return db.transaction("rw", [db.wishlist, db.expenses, db.wallets, db.categories, db.history], async () => {
        const item = await active(db, id);
        if (Date.now() < cooldownEnd(item)) throw new Error("The 48-hour waiting period is still active.");
        if (!cents(price) || !price || !isDate(date)) throw new Error("Check your price and purchase date.");
        await checkWallet(db, wallet);
        if (category !== null) {
            const row = await db.categories.get(category);
            if (!row || row.deleted_at) throw new Error("Choose an existing category.");
        }
        const previous = await db.expenses.get(id);
        const stamp = changed();
        if (previous) stamp.updated_at = nextTime(previous);
        const entry = { id, category_id: category, amount: fromCents(price), wallet_id: wallet,
            note: item.name, spent_on: date, created_at: stamp.updated_at, deleted_at: null, ...stamp };
        await db.expenses.put(entry);
        if (previous) await recordChange(db, previous, entry, "purchase");
    });
}
