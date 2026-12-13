import { createContext, useContext } from 'react';
import type { AccountDb } from "../database/schema";

export const DbContext = createContext<AccountDb | null>(null);

export function useDb() {
    const db = useContext(DbContext);
    if (!db) throw new Error('No account database is open.');
    return db;
}
