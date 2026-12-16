import { downloadFile } from "../../mobile/android";
import { renewalCalendar } from "../../services/renewalCalendar";
import { shiftMonth } from "../../utils/format";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Subscription } from "../../database/schema";
import { annualCost, deleteSubscription, nextRenewal, readSubscriptions, saveSubscription } from "../../database/subscriptions";
import { fromCents, parseCents } from "../../domain/money";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { useWallets } from "../../hooks/useWallets";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import Sheet from "../../components/ui/Sheet";
import WalletSelect from "../wallets/WalletSelect";

const cycles = { 1: "Monthly", 3: "Quarterly", 12: "Yearly" };
const displayDate = (date: string) => new Date(date + "T12:00:00").toLocaleDateString(undefined, {
    day: "numeric", month: "short", year: "numeric",
});

type Editor = { item?: Subscription; date: string; close: () => void };

function SubscriptionSheet({ item, date, close }: Editor) {
    const db = useDb();
    const wallets = useWallets();
    const [name, setName] = useState(item?.name ?? "");
    const [amount, setAmount] = useState(item ? String(fromCents(item.amount_cents)) : "");
    const [cycle, setCycle] = useState(item?.interval_months ?? 1);
    const [due, setDue] = useState(item?.first_due ?? date);
    const [wallet, setWallet] = useState(item?.wallet_id ?? "");
    const [paused, setPaused] = useState(item?.paused ?? false);
    const [error, setError] = useState("");
    const { submit, saving } = useSave(setError);

    async function save() {
        try {
            await saveSubscription(db, {
                name, first_due: due, amount_cents: parseCents(amount), interval_months: cycle,
                wallet_id: wallet || null, paused,
            }, item?.id);
            close();
        } catch (err) {
            if (err instanceof Error && err.name === "Error") setError(err.message);
            else throw err;
        }
    }

    return (
        <Sheet title={item ? "Edit subscription" : "New subscription"} error={error} saving={saving}
            saveLabel={item ? "Save changes" : "Add subscription"} onSave={() => submit(save)} onClose={close}
            onDelete={item ? () => {
                if (window.confirm("Remove this subscription reminder from Khata?"))
                    submit(async () => { await deleteSubscription(db, item.id); close(); });
            } : undefined}>
            <label className="eyebrow" htmlFor="sub-name">Service</label>
            <input id="sub-name" maxLength={80} placeholder="Internet, music, cloud storage…" value={name}
                onChange={e => setName(e.target.value)} />
            <div className="entry-fields">
                <label className="wallet-select">Price per bill
                    <input inputMode="decimal" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} />
                </label>
                <label className="wallet-select">Billing cycle
                    <select value={cycle} onChange={e => setCycle(Number(e.target.value) as Subscription["interval_months"])}>
                        {Object.entries(cycles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </label>
            </div>
            <label className="wallet-select">First renewal
                <input type="date" min="1000-01-01" value={due} onChange={e => setDue(e.target.value)} />
                {alternateDate(due) && <small>{alternateDate(due)}</small>}
            </label>
            {wallets.length > 0 && <WalletSelect wallets={wallets} value={wallet} onChange={setWallet} />}
            {item && <label className="check-line">
                <input type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)} />
                Pause tracking
            </label>}
            <small>Khata tracks renewals only. Record payments in Activity or use a recurring expense. Changes here won’t affect your service provider.</small>
        </Sheet>
    );
}

export default function Subscriptions({ date }: { date: string }) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const wallets = useWallets();
    const [editor, setEditor] = useState<{ item?: Subscription } | null>(null);
    const rows = useLiveQuery(() => readSubscriptions(db), [db]) ?? [];
    const pending = useLiveQuery(async () => (await db.meta.get("subscription-sync"))?.value === "unavailable", [db]);
    const ordered = rows.map(item => ({ item, next: nextRenewal(item, date) }))
        .sort((a, b) => Number(a.item.paused) - Number(b.item.paused) || a.next.localeCompare(b.next));
    const yearly = annualCost(rows);
    const active = ordered.filter(r => !r.item.paused);
    const hasRenewals = active.length > 0 && active[0].next < shiftMonth(date.slice(0, 7), 12) + date.slice(7);

    const [exportError, setExportError] = useState(false);
    async function download() {
        const file = new Blob([renewalCalendar(rows, date)], { type: "text/calendar;charset=utf-8" });
        setExportError(false);
        try { await downloadFile("Khata-renewals-" + date + ".ics", file); }
        catch { setExportError(true); }
    }
    return (
        <section className="card subscriptions" aria-label="Subscriptions">
            <div className="between">
                <h3>Subscriptions</h3>
                <button className="primary" onClick={() => setEditor({})}>+ Subscription</button>
            </div>
            {pending && rows.length > 0 && <p className="small" role="status">Saved on this device until the subscriptions migration is applied in Supabase.</p>}
            {!rows.length ? <p className="small muted">Track renewals and annual costs without adding expenses.</p> : (
                <div className="sub-grid">
                    <div className="sub-cost">
                        <span>Annual cost · {active.length} active</span>
                        <strong>{fmtCents(yearly)}</strong>
                        <span>{fmtCents(Math.round(yearly / 12))} per month on average</span>
                    </div>
                    <div className="sub-list">
                        {ordered.map(({ item, next }) => (
                            <button key={item.id} onClick={() => setEditor({ item })} aria-label={"Edit subscription " + item.name}>
                                <span><b>{item.name}</b>
                                    <small>{item.paused ? "Paused" : next === date ? "Renews today" : "Renews " + displayDate(next)}</small>
                                    {!item.paused && alternateDate(next) && <small>{alternateDate(next)}</small>}
                                </span>
                                <span>{fmtCents(item.amount_cents)}
                                    <small>{cycles[item.interval_months]} · {wallets.find(w => w.id === item.wallet_id)?.name ?? "Main"}</small>
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            )}
            {hasRenewals && (
                <div className="calendar-export">
                    <button className="link" onClick={download}>Download renewal calendar ↓</button>
                    {exportError && <small role="alert">Calendar file was not saved.</small>}
                    <small>Import the next 12 months into your calendar. Includes service names and three-day reminders. Changes in Khata won’t update the file.</small>
                </div>
            )}
            {editor && <SubscriptionSheet {...editor} date={date} close={() => setEditor(null)} />}
        </section>
    );
}
