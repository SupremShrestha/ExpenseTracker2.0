import { useCallback, useEffect, useState } from "react";
import { deleteTransaction, restoreTransaction, type Deletion } from "../../database/writes";
import type { Transaction } from "../../domain/transactions";
import { useDb } from "../../hooks/useDb";
import { fmtCents } from "../../utils/format";

type Notice = { message: string; deletion?: Deletion };

export function useUndoDelete() {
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
        const message = `${label} of ${fmtCents(entry.amountCents)} deleted`;
        setNotices(queue => [...queue, { deletion, message }]);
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
                ? { ...item, message: "Couldn’t restore. Try again." } : item));
        } finally {
            setBusy(false);
        }
    }

    const feedback = notice && (
        <div className="undo-notice" role="status">
            <span>{notice.message}</span>
            {notice.deletion && <button type="button" onClick={undo} disabled={busy}>Undo</button>}
            <button type="button" aria-label="Dismiss" disabled={busy} onClick={() => dismiss(notice)}>×</button>
        </div>
    );
    return { remove, feedback };
}
