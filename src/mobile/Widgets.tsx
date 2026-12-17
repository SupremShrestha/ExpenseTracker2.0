import { widgetSpending } from "./widgetSpending";
import { weekRange } from "../domain/period";
import { region } from "../utils/region";
import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { readBalances } from "../database/wallets";
import { readTransactions } from "../database/queries";
import { readBudget } from "../database/budgets";
import { useDb } from "../hooks/useDb";
import { useAmounts, usePrivacy } from "../features/privacy/context";
import { clearWidget, Khata, type Snapshot, type WidgetKind } from "./android";

const SHOW = "show-android-widget-amounts";

function useWidgetAccess() {
    const db = useDb();
    const { hidden, lock } = usePrivacy();
    const enabled = useLiveQuery(async () => (await db.meta.get(SHOW))?.value === "on", [db]);
    return { enabled, blocked: hidden || !!lock };
}

// Mounted only inside an unlocked account. Never pass identity, transaction
// descriptions, receipts or account credentials to the launcher.
export function WidgetSync({ date }: { date: string }) {
    const db = useDb();
    const { fmtCents } = useAmounts();
    const { enabled, blocked } = useWidgetAccess();
    const allowed = enabled && !blocked;
    const data = useLiveQuery(async (): Promise<Snapshot | null> => {
        if (!allowed) return null;
        const month = date.slice(0, 7);
        const week = weekRange(date).start;
        const start = week < month + "-01" ? week : month + "-01";
        const [[row], entries, { balances }] = await Promise.all([
            readBudget(db, month, date),
            readTransactions(db, { start, end: date }),
            readBalances(db, date),
        ]);
        const snapshot: Snapshot = {
            date, ...widgetSpending(date, entries, fmtCents),
            balance: fmtCents([...balances.values()].reduce((sum, value) => sum + value, 0)),
        };
        if (!row || row.allowance === null) return snapshot;
        return {
            ...snapshot, allowance: fmtCents(row.allowance),
            remaining: fmtCents(Math.abs(row.remaining)), over: row.remaining < 0,
            percent: Math.min(100, Math.floor(row.spent / row.limit * 100)),
        };
    }, [db, date, allowed, fmtCents, region().rupees]);
    useEffect(() => clearWidget, []);
    useEffect(() => {
        if (!allowed || data?.date !== date) {
            clearWidget();
            return;
        }
        void Khata.updateBudget(data).catch(clearWidget);
    }, [allowed, date, data]);
    return null;
}

const choices: { kind: WidgetKind; name: string; description: string }[] = [
    { kind: "quick", name: "Quick Add", description: "Add income or an expense. Tap the K for Activity." },
    { kind: "budget", name: "Budget", description: "Daily allowance and monthly spending." },
    { kind: "balance", name: "Total Balance", description: "All wallets, plus this month’s income and expenses." },
    { kind: "today", name: "Today", description: "Net today, expenses and income. Tap an amount to add an entry." },
    { kind: "week", name: "This Week", description: "Weekly net, spending by day and a shortcut to your report." },
    { kind: "month", name: "This Month", description: "Monthly net and the share of income spent." },
];

export default function Widgets() {
    const db = useDb();
    const { enabled, blocked } = useWidgetAccess();
    const [message, setMessage] = useState("");
    async function pin(kind: WidgetKind) {
        setMessage("");
        try {
            if ((await Khata.pin({ kind })).requested) return;
        } catch { /* Some launchers require manual placement. */ }
        setMessage("Touch and hold your home screen, choose Widgets, then find Khata.");
    }
    return (
        <section className="card">
            <h3>Home screen widgets</h3>
            {choices.map(({ kind, name, description }) => (
                <div key={kind} className="between widget-choice">
                    <div><b>{name}</b><small>{description}</small></div>
                    <button aria-label={"Pin " + name} onClick={() => pin(kind)}>+ Pin</button>
                </div>
            ))}
            {message && <p role="status">{message}</p>}
            <label className="check-line">
                <input type="checkbox" checked={!!enabled} disabled={enabled === undefined || (blocked && !enabled)}
                    onChange={e => {
                        if (!e.target.checked) clearWidget();
                        db.meta.put({ key: SHOW, value: e.target.checked ? "on" : "off" })
                            .catch(() => setMessage("Couldn’t save widget preferences."));
                    }} />
                Show amounts on the home screen
            </label>
            <small>{blocked ? "App lock or privacy mode keeps widget amounts hidden." :
                "Anyone who sees these widgets can read the amounts. Open Khata to refresh."}</small>
        </section>
    );
}
