import { receiptIds } from "../database/receipts";
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Category } from "../database/schema";
import {
    readCategories, readExpenses, readFrequentCategories, readGoals,
    readTransactions, readRules, readYearExpenses,
} from '../database/queries';
import { useDb } from './useDb';

const noCategories: Category[] = [];

export function useCategories(): Category[] {
    const db = useDb();
    return useLiveQuery(() => readCategories(db), [db]) ?? noCategories;
}

export function useFrequentCategories() {
    const db = useDb();
    return useLiveQuery(() => readFrequentCategories(db), [db]) ?? [];
}

export function useExpenses(month: string) {
    const db = useDb();
    const result = useLiveQuery(
        async () => ({ month, rows: await readExpenses(db, month) }),
        [db, month],
    );
    return result?.month === month ? result.rows : undefined;
}

export function useYearExpenses(year: number) {
    const db = useDb();
    return useLiveQuery(() => readYearExpenses(db, year), [db, year]);
}

export function useGoals() {
    const db = useDb();
    return useLiveQuery(() => readGoals(db), [db]) ?? [];
}

export function useRules() {
    const db = useDb();
    return useLiveQuery(() => readRules(db), [db]) ?? [];
}

export function useReceiptIds() {
    const db = useDb();
    return useLiveQuery(() => receiptIds(db), [db]);
}

// A null month selects the entire history for Activity.
export function useTransactions(month: string | null) {
    const db = useDb();
    const result = useLiveQuery(
        async () => ({ month, rows: await readTransactions(db, month) }),
        [db, month],
    );
    return result?.month === month ? result.rows : undefined;
}

export function useCategoryLookup() {
    const categories = useCategories();
    return useMemo(() => {
        const byId = new Map(categories.map(c => [c.id, c]));
        const catName = (id: string | null) => byId.get(id ?? '')?.name ?? 'Uncategorized';
        return { categories, catName };
    }, [categories]);
}
