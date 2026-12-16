import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { readExpenses } from "../database/queries";
import { readBudget } from "../database/budgets";
import { useDb } from "../hooks/useDb";
import { useAmounts, usePrivacy } from "../features/privacy/context";
import { clearWidget, Khata } from "./android";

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
    const data = useLiveQuery(async () => {
        if (!allowed) return null;
        const month = date.slice(0, 7);
        const [row] = await readBudget(db, month, date);
        if (row) return { date, spent: row.spent, allowance: row.allowance };
        const entries = await readExpenses(db, { start: month + "-01", end: date });
        return { date, spent: entries.reduce((n, entry) => n + entry.amountCents, 0), allowance: null };
    }, [db, date, allowed]);
    const spent = data && fmtCents(data.spent);
    const allowance = data && data.allowance !== null ? fmtCents(data.allowance) : undefined;
    useEffect(() => clearWidget, []);
    useEffect(() => {
        if (!allowed || !spent || data?.date !== date) {
            clearWidget();
            return;
        }
        void Khata.updateBudget({ date, spent, allowance }).catch(clearWidget);
    }, [allowed, date, data?.date, spent, allowance]);
    return null;
}

export default function Widgets() {
    const db = useDb();
    const { enabled, blocked } = useWidgetAccess();
    const [message, setMessage] = useState("");
    async function pin(kind: "quick" | "budget") {
        setMessage("");
        try {
            if ((await Khata.pin({ kind })).requested) return;
        } catch { /* Some launchers require manual placement. */ }
        setMessage("Touch and hold your home screen, choose Widgets, then find Khata.");
    }
    return (
        <section className="card">
            <h3>Home screen widgets</h3>
            <p className="small muted">Quick Add opens a new entry. Budget shows the last update from this app.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button onClick={() => pin("quick")}>Pin Quick Add</button>
                <button onClick={() => pin("budget")}>Pin Budget</button>
            </div>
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
                "Anyone who can see your home screen can read these amounts. Open Khata to refresh."}</small>
        </section>
    );
}
