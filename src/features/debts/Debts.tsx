import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { readDebts, removeDebtEntry, otherShares, type Debt } from "../../database/debts";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { useWallets } from "../../hooks/useWallets";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import DebtSheet, { type Editor } from "./DebtSheet";
import "./debts.css";

type Props = { today: string; focusId?: string };

export default function Debts({ today, focusId }: Props) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const rows = useLiveQuery(() => readDebts(db), [db]);
    const pending = useLiveQuery(async () => (await db.meta.get("debt-sync"))?.value === "unavailable", [db]);
    const wallets = useWallets();
    const wallet = (id: string | null) => wallets.find(w => w.id === id)?.name ?? "Main";
    const [editor, setEditor] = useState<Editor | null>(null);
    const [view, setView] = useState<"Open" | "Settled" | "All">(focusId ? "All" : "Open");
    const [search, setSearch] = useState("");
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);

    if (!rows) return <p role="status">Loading debts…</p>;
    const key = search.trim().toLowerCase();
    const matches = rows.filter(({ entry, accounts }) =>
        [entry.note, ...accounts.map(p => p.name)].some(s => s.toLowerCase().includes(key)));
    const visible = matches.filter(d => view === "All" || (d.outstanding > 0 || d.conflict) === (view === "Open"))
        .sort((a, b) => Number(b.entry.id === focusId) - Number(a.entry.id === focusId)
            || (a.entry.due_on ?? "z").localeCompare(b.entry.due_on ?? "z"));
    function total(incoming: boolean) {
        return matches.reduce((sum, d) => sum + (d.owedToMe === incoming
            ? d.accounts.filter(p => !key || d.entry.note.toLowerCase().includes(key) || p.name.toLowerCase().includes(key))
                .reduce((n, p) => n + Math.max(0, p.remaining), 0) : 0), 0);
    }
    function remove(id: string, message: string) {
        if (!window.confirm(message)) return;
        submit(async () => {
            setError("");
            await removeDebtEntry(db, id);
            setView("Open");
        });
    }
    function card(debt: Debt) {
        const { entry, accounts, payments, mine, owedToMe, outstanding } = debt;
        const split = entry.kind === "split";
        const overdue = outstanding > 0 && entry.due_on && entry.due_on < today;
        const title = split ? entry.note : entry.person;
        return (
            <article key={entry.id} aria-label={title} className="card debt-card">
                <div className="between">
                    <div>
                        <small>{split ? "Shared bill" : owedToMe ? "You lent" : "You borrowed"} · {entry.recorded_on}</small>
                        <h3>{title}</h3>
                    </div>
                    <div className="debt-principal"><b>{fmtCents(entry.amount_cents)}</b>
                        <small>{split && entry.person ? "Paid by " + entry.person : wallet(entry.wallet_id)}</small>
                    </div>
                </div>
                {split && <small>Your share {fmtCents(mine)}{entry.person && " · " + otherShares(entry).map(p => p.name + " " + fmtCents(p.cents)).join(" · ")}</small>}
                {!split && entry.note && <p className="small">{entry.note}</p>}
                {entry.due_on && outstanding > 0 && <p className={overdue ? "small danger" : "small muted"}>
                    {overdue ? "Overdue" : "Due"} · {entry.due_on} {alternateDate(entry.due_on)}
                </p>}
                {debt.conflict && <p className="error" role="alert">Payments exceed or no longer match the shares. Review the history and undo extra payments.</p>}
                {accounts.map(p => (
                    <div key={p.name} className="debt-person">
                        <div>
                            <small>{owedToMe ? p.name + " owes you" : "You owe " + p.name}</small>
                            <b>{p.remaining > 0 ? fmtCents(p.remaining) : "Settled"}</b>
                            {p.paid > 0 && <small>{fmtCents(p.paid)} of {fmtCents(p.cents)} paid</small>}
                        </div>
                        {p.remaining > 0 && <button onClick={() => setEditor({ mode: "settle", debt, person: p.name })}
                            aria-label={"Settle with " + p.name}>Settle</button>}
                    </div>
                ))}
                {payments.length > 0 ? <details>
                    <summary>Payment history ({payments.length})</summary>
                    {payments.map(p => (
                        <div className="debt-person" key={p.id}>
                            <div><b>{p.person} · {fmtCents(p.amount_cents)}</b><small>{p.recorded_on} · {wallet(p.wallet_id)}</small></div>
                            <button disabled={saving} onClick={() => remove(p.id, "Undo this payment and reverse its wallet change?")}>Undo</button>
                        </div>
                    ))}
                    <small>Undo payments before changing or removing the original entry.</small>
                </details> : <div className="debt-tools">
                    <button className="ghost" onClick={() => setEditor({ mode: split ? "split" : "loan", debt })}>Edit</button>
                    <button className="ghost" disabled={saving} onClick={() => remove(entry.id, split
                        ? "Remove this bill, your expense share and all amounts owed?"
                        : "Remove this loan and reverse its wallet change?")}>Delete</button>
                </div>}
            </article>
        );
    }
    return (
        <section className="debts" aria-label="Debts and shared bills">
            <div className="debt-summary">
                <div><span>Owed to you</span><strong>{fmtCents(total(true))}</strong></div>
                <div><span>You owe</span><strong>{fmtCents(total(false))}</strong></div>
            </div>
            <div className="debt-actions">
                <button className="primary" onClick={() => setEditor({ mode: "loan" })}>+ Loan</button>
                <button onClick={() => setEditor({ mode: "split" })}>Split bill</button>
            </div>
            {pending && rows.length > 0 && <p role="status" className="small">Debt records stay on this device until the debts migration runs in Supabase.</p>}
            {rows.length > 0 && <>
                <input type="search" aria-label="Search debts" placeholder="Find a person or bill" value={search}
                    onChange={e => setSearch(e.target.value)} />
                <div className="debt-switch" role="group" aria-label="Debt status">
                    {(["Open", "Settled", "All"] as const).map(v => <button key={v} aria-pressed={view === v}
                        onClick={() => setView(v)}>{v}</button>)}
                </div>
            </>}
            {error && <p className="error" role="alert">{error}</p>}
            {visible.map(card)}
            {!visible.length && <p className="center muted debt-empty">{!rows.length ?
                "Record money you lent or borrowed, or split a shared bill with friends." :
                key ? "No matching entries." : view === "Settled" ? "No settled entries yet." : "You’re all caught up."}</p>}
            {editor && <DebtSheet editor={editor} today={today} close={saved => {
                setEditor(null);
                if (saved) { setSearch(""); setView("All"); }
            }} />}
        </section>
    );
}
