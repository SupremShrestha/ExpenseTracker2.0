import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Category, Expense } from './db';
import { readExpenses } from './expenses';
import { useDb } from './useDb';

const noCategories: Category[] = [];

export function useCategories(): Category[] {
    const db = useDb();
    return useLiveQuery(
        () => db.categories.filter(c => !c.deleted_at).sortBy('name'),
        [db],
    ) ?? noCategories;
}

// A null month selects the entire history for Activity.
export function useExpenses(month: string | null): Expense[] | undefined {
    const db = useDb();
    const result = useLiveQuery(
        async () => ({ month, rows: await readExpenses(db, month) }),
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
