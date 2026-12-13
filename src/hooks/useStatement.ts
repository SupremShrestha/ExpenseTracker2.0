import { useLiveQuery } from "dexie-react-hooks";
import { readSchedule, readStatement, validRange } from "../database/statements";
import type { DateRange } from "../database/queries";
import { useDb } from "./useDb";

export function useStatement({ start, end }: DateRange) {
    const db = useDb();
    const result = useLiveQuery(async () => {
        const range = { start, end };
        return validRange(range) ? readStatement(db, range) : undefined;
    }, [db, start, end]);
    return result?.start === start && result.end === end ? result : undefined;
}

export function useSchedule(month: string, today: string) {
    const db = useDb();
    const snapshot = useLiveQuery(async () => ({
        month, today, rows: await readSchedule(db, month, today),
    }), [db, month, today]);
    return snapshot?.month === month && snapshot.today === today ? snapshot.rows : undefined;
}
