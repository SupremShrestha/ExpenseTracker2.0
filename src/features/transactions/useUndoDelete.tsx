import { useCallback, useEffect, useState } from "react";
import { deleteTransaction, restoreTransaction, type Deletion } from "../../database/writes";
import type { Transaction } from "../../domain/transactions";
import { useDb } from "../../hooks/useDb";
import { useAmounts } from "../privacy/context";

type Notice = { message: string; cents?: number; deletion?: Deletion };

export function useUndoDelete() {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const [notices, setNotices] = useState<Notice[]>([]);
    const [busy, setBusy] = useState(false);
    const notice = notices.at(-1);
    const dismiss = useCallback((item: Notice) => {
        setNotices(queue => queue.filter(n => n !== item));
    }, []);

    useEffect(() => {
        if (!notice || busy) return;
        const timer = window.setTimeout(() => dismiss(notice), 10_000);
        return () => clearTimeout(timer);
    }, [notice, busy, dismiss]);

    const remove = useCallback(async (entry: Transaction) => {
        const deletion = await deleteTransaction(db, entry.kind, entry.id);
        if (!deletion) return;
        const label = entry.kind === "income" ? "Income" : "Expense";
        setNotices(queue => [...queue, { deletion, message: label, cents: entry.amountCents }]);
    }, [db]);

    async function undo() {
        if (!notice?.deletion || busy) return;
        setBusy(true);
        try {
            const restored = await restoreTransaction(db, notice.deletion);
            dismiss(notice);
            if (!restored) setNotices(queue => [...queue, { message: "This entry has changed since deletion." }]);
        } catch {
            setNotices(queue => queue.map(item => item === notice
                ? { ...item, cents: undefined, message: "Couldn’t restore. Try again." } : item));
        } finally {
            setBusy(false);
        }
    }

    const feedback = notice && (
        <div className="undo-notice" role="status">
            <span>{notice.cents === undefined ? notice.message : `${notice.message} of ${fmtCents(notice.cents)} deleted`}</span>
            {notice.deletion && <button type="button" onClick={undo} disabled={busy}>Undo</button>}
            <button type="button" aria-label="Dismiss" disabled={busy} onClick={() => dismiss(notice)}>×</button>
        </div>
    );
    return { remove, feedback };
}
