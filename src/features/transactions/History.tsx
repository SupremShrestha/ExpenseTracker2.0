import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { previewRecovery, readBin, readHistory, recover, type Identity, type Recovery, type Snapshot, type Target } from "../../database/history";
import type { Revision } from "../../database/schema";
import { useDb } from "../../hooks/useDb";
import { useCategories } from "../../hooks/useData";
import { useWallets } from "../../hooks/useWallets";
import { useAmounts } from "../privacy/context";
import "./history.css";

const actions: Record<Revision["action"], string> = {
    edit: "Edited", delete: "Deleted", restore: "Restored", revert: "Version restored",
    category: "Category removed", import: "Backup restored", purchase: "Purchased again",
};
const when = (value: string) => new Date(value).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const label = (kind: Identity["kind"]) => kind === "expense" ? "Expense" : "Income";
type Item = {
    key: string;
    kind: Identity["kind"];
    action: string;
    time: string;
    value: Snapshot;
    before?: Snapshot;
    receipt?: Revision["receipt_change"];
    target?: Target;
};

function changeItem(r: Awaited<ReturnType<typeof readHistory>>[number]): Item {
    const changed = r.before.amountCents !== r.after.amountCents || r.before.note !== r.after.note
        || r.before.date !== r.after.date || r.before.categoryId !== r.after.categoryId || r.before.walletId !== r.after.walletId;
    return {
        key: r.id, kind: r.kind, action: actions[r.action], time: r.created_at,
        value: r.after, before: changed ? r.before : undefined, receipt: r.receipt_change,
        target: changed ? { kind: r.kind, id: r.transaction_id, revision: r.id } : undefined,
    };
}

function message(error: unknown) {
    return error instanceof Error && error.name === "Error" ? error.message : "Couldn’t open this version. Try again.";
}

type Props = { bin?: boolean; entry?: Identity; onRestored?: () => void };

export default function History({ bin = false, entry, onRestored }: Props) {
    const db = useDb();
    const { signedAmount } = useAmounts();
    const wallets = useWallets();
    const categories = useCategories();
    const [query, setQuery] = useState("");
    const [limit, setLimit] = useState(25);
    const [review, setReview] = useState<{ key: string; preview?: Recovery; error?: string }>();
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState("");
    const pending = useLiveQuery(async () => (await db.meta.get("history-sync"))?.value === "unavailable", [db]);
    const rows = useLiveQuery(async (): Promise<Item[]> => {
        if (!bin) return (await readHistory(db, entry)).map(changeItem);
        return (await readBin(db)).map(row => ({
            key: row.kind + row.id, action: "Deleted", time: row.deletedAt, kind: row.kind, value: row.value,
            target: { id: row.id, kind: row.kind, deletedAt: row.deletedAt },
        }));
    }, [db, bin, entry?.kind, entry?.id]);

    const wallet = (v: Snapshot) => !v.walletId ? "Main"
        : wallets.find(w => w.id === v.walletId)?.name ?? "Removed wallet";
    const category = (v: Snapshot) => !v.categoryId ? "Uncategorized"
        : categories.find(c => c.id === v.categoryId)?.name ?? "Removed category";
    const amount = (kind: Identity["kind"], v: Snapshot) => signedAmount(kind === "expense" ? -v.amountCents : v.amountCents);
    const detail = (kind: Identity["kind"], v: Snapshot) =>
        [v.date, wallet(v), kind === "expense" && category(v)].filter(Boolean).join(" · ");
    const search = query.trim().toLowerCase();
    const filtered = !search ? rows : rows?.filter(item => [item.action, item.kind, item.value.note,
        detail(item.kind, item.value), item.before?.note, item.before && detail(item.kind, item.before)]
        .join(" ").toLowerCase().includes(search));

    async function reviewItem(key: string, target: Target) {
        setNotice("");
        setSaving(true);
        try {
            setReview({ key, preview: await previewRecovery(db, target) });
        } catch (err) {
            setReview({ key, error: message(err) });
        } finally { setSaving(false); }
    }

    async function restore(key: string, preview: Recovery) {
        setSaving(true);
        try {
            await recover(db, preview);
            setReview(undefined);
            setNotice(label(preview.target.kind) + " restored to " + preview.result.date + ".");
            onRestored?.();
        } catch (err) {
            setReview({ key, error: message(err) });
        } finally { setSaving(false); }
    }

    function comparison(v: Snapshot, kind: Identity["kind"], title: string) {
        return <div className="history-side">
            <small>{title}</small>
            <b>{amount(kind, v)}</b>
            <span>{v.note || "No note"}</span>
            <small>{detail(kind, v)}</small>
        </div>;
    }

    return (
        <section className="history" aria-label={bin ? "Deleted transactions" : "Transaction history"}>
            {!entry && <>
                <div className="between">
                    <h2>{bin ? "Recycle bin" : "Change history"}</h2>
                    <small>All months</small>
                </div>
                <p className="muted small">{bin
                    ? "Restore deleted income and expenses to their original dates. Receipt photos are only available with immediate Undo."
                    : "Review edits and restores since history was enabled. Restoring a version records a new change."}</p>
                <input type="search" aria-label={bin ? "Search deleted transactions" : "Search history"}
                    placeholder="Search notes, dates, wallets or categories" value={query}
                    onChange={e => { setQuery(e.target.value); setReview(undefined); setLimit(25); }} />
            </>}
            {pending && !bin && <p className="muted small">History stays on this device until the Supabase history migration runs.</p>}
            {notice && <p role="status">{notice}</p>}
            {!filtered ? <p role="status">Loading…</p> : !filtered.length ?
                <p className="history-empty muted">{search ? "No matches." : bin ? "Your recycle bin is empty." : "No changes recorded yet."}</p> :
                filtered.slice(0, limit).map(item => {
                    const { kind, key, value, target, before } = item;
                    const open = review?.key === key;
                    const preview = open && review.preview;
                    const same = preview && JSON.stringify(preview.current) === JSON.stringify(preview.result);
                    return (
                        <article key={key} className="history-item" aria-label={value.note || label(kind)}>
                            <div className="between history-meta">
                                <span>{item.action} · {label(kind)}</span>
                                <time dateTime={item.time}>{when(item.time)}</time>
                            </div>
                            {preview && !same ? null : before ? <div className="history-pair">
                                {comparison(before, kind, "Before")}
                                {comparison(value, kind, "After")}
                            </div> : <>
                                <div className="between history-name"><b>{value.note || label(kind)}</b><b>{amount(kind, value)}</b></div>
                                <small>{detail(kind, value)}</small>
                            </>}
                            {item.receipt && <small>Receipt {item.receipt}</small>}
                            {target && !open && <button type="button" disabled={saving} className="history-review"
                                onClick={() => reviewItem(key, target)}>{bin ? "Review restore" : "Review previous version"}</button>}
                            {open && <div className="history-confirm">
                                {review.error && <p role="alert" className="error">{review.error}</p>}
                                {preview && (same ? <p>Already matches the current entry.</p> : <>
                                    <b>{bin ? "Restore this transaction?" : "Restore the previous version?"}</b>
                                    <div className="history-pair">
                                        {!bin && comparison(preview.current, kind, "Current entry")}
                                        {comparison(preview.result, kind, "After restore")}
                                    </div>
                                    {preview.missingWallet && <p>The original wallet is unavailable. This will use Main.</p>}
                                    {preview.missingCategory && <p>The original category is unavailable. This will use Uncategorized.</p>}
                                    {entry && <p>Unsaved edits will be discarded.</p>}
                                    {!bin && kind === "expense" && <p>Receipt attachments won’t change.</p>}
                                </>)}
                                <div className="history-buttons">
                                    <button type="button" disabled={saving} onClick={() => setReview(undefined)}>Close preview</button>
                                    {preview && !same && <button type="button" className="primary" disabled={saving}
                                        onClick={() => restore(key, preview)}>{bin ? "Restore transaction" : "Restore version"}</button>}
                                </div>
                            </div>}
                        </article>
                    );
                })}
            {filtered && filtered.length > limit && <button type="button" onClick={() => setLimit(limit + 25)}>Show more</button>}
        </section>
    );
}
