import { useLiveQuery } from "dexie-react-hooks";
import { readBalances, readWallets } from "../database/wallets";
import { useDb } from "./useDb";

export function useWallets() {
    const db = useDb();
    return useLiveQuery(() => readWallets(db), [db]) ?? [];
}

export function useWalletBalances() {
    const db = useDb();
    return useLiveQuery(() => readBalances(db), [db]);
}

export function useWalletSyncPending() {
    const db = useDb();
    return useLiveQuery(async () => (await db.meta.get("wallet-sync"))?.value === "unavailable", [db]);
}
