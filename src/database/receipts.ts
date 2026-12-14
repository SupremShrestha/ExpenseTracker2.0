import type { AccountDb } from "./schema";

// Cap the encoded size too, since sync and backups carry the complete data URL.
export const RECEIPT_LIMIT = 600_000;
const prefix = "data:image/jpeg;base64,";

export function validPhoto(value: unknown): value is string {
    if (typeof value !== "string" || value.length > RECEIPT_LIMIT || !value.startsWith(prefix + "/9j/")) return false;
    const bytes = value.slice(prefix.length);
    return bytes.length >= 8 && bytes.length % 4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(bytes)
        && atob(bytes.slice(-8)).endsWith("\xff\xd9");
}

// Called in the same transaction as its expense. Null clears the image on
// every device, leaving only a tombstone for incremental sync.
export async function writeReceipt(db: AccountDb, id: string, photo: string | null, timestamp: string) {
    if (photo !== null && !validPhoto(photo)) throw new Error("Invalid receipt photo.");
    const previous = await db.receipts.get(id);
    if (!photo && !previous) return;
    await db.receipts.put({
        id, photo: photo ?? "", created_at: previous?.created_at ?? timestamp,
        updated_at: timestamp, deleted_at: photo ? null : timestamp, dirty: 1,
    });
}

// Read only index keys for lists, never hundreds of image payloads.
export function receiptIds(db: AccountDb) {
    return db.transaction("r", db.receipts, async () => {
        const ids = new Set(await db.receipts.toCollection().primaryKeys());
        for (const id of await db.receipts.orderBy("deleted_at").primaryKeys()) ids.delete(id);
        return ids;
    });
}
