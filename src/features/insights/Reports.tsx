import { useState } from "react";
import { validRange } from "../../database/statements";
import type { DateRange } from "../../database/queries";
import { useStatement } from "../../hooks/useStatement";
import { useAmounts } from "../privacy/context";
import { isDate } from "../../utils/validation";
import { monthRange, weekRange } from "../../domain/period";

const periods = ["Week", "Month", "Year", "Custom"] as const;
type Period = typeof periods[number];
type Format = "pdf" | "xlsx";

export default function Reports({ month, today }: { month: string; today: string }) {
    const { fmtCents, signedAmount } = useAmounts();
    const [period, setPeriod] = useState<Period>("Month");
    const [anchor, setAnchor] = useState(today.startsWith(month) ? today : month + "-01");
    const [custom, setCustom] = useState(() => monthRange(month));
    const [busy, setBusy] = useState<Format | null>(null);
    const [error, setError] = useState("");

    function dates(): DateRange {
        if (period === "Custom") return custom;
        if (!isDate(anchor)) return { start: "", end: "" };
        const year = anchor.slice(0, 4);
        if (period === "Year") return { start: year + "-01-01", end: year + "-12-31" };
        if (period === "Week") return weekRange(anchor);
        return monthRange(anchor.slice(0, 7));
    }
    const range = dates();
    const statement = useStatement(range);
    const empty = !statement || !(statement.entries.length || statement.transfers.length || statement.cash.length);

    async function download(format: Format) {
        if (!statement || busy || empty) return;
        setBusy(format);
        setError("");
        try {
            const blob = format === "pdf"
                ? (await import("../../services/reports/pdf")).pdfStatement(statement)
                : await (await import("../../services/reports/excel")).excelStatement(statement);
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `Khata-${statement.start}-to-${statement.end}.${format}`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
        } catch {
            setError("Couldn’t create this statement. Try a shorter date range or the other file format.");
        } finally {
            setBusy(null);
        }
    }

    return (
        <section className="card reports" aria-label="Financial reports">
            <h2>Account statement</h2>
            <p className="small muted">All wallets · Recorded transactions only</p>
            <div className="period-picker" role="group" aria-label="Report period">
                {periods.map(p => (
                    <button key={p} disabled={!!busy} aria-pressed={period === p} onClick={() => {
                        if (p === "Custom" && validRange(range)) setCustom(range);
                        setPeriod(p);
                        setError("");
                    }}>{p}</button>
                ))}
            </div>
            <div className="report-dates">
                {period === "Custom" ? (
                    <>
                        <label>From<input type="date" disabled={!!busy} value={custom.start}
                            onChange={e => setCustom({ ...custom, start: e.target.value })} /></label>
                        <label>Through<input type="date" disabled={!!busy} value={custom.end}
                            onChange={e => setCustom({ ...custom, end: e.target.value })} /></label>
                    </>
                ) : period === "Year" ? (
                    <label>Year<input type="number" min="1000" max="9999" disabled={!!busy}
                        value={anchor.split("-")[0]} onChange={e => setAnchor(e.target.value + "-01-01")} /></label>
                ) : period === "Week" ? (
                    <label>Week containing<input type="date" value={anchor} disabled={!!busy}
                        onChange={e => setAnchor(e.target.value)} /></label>
                ) : (
                    <label>Month<input type="month" value={anchor.slice(0, 7)} disabled={!!busy}
                        onChange={e => setAnchor(e.target.value ? e.target.value + "-01" : "")} /></label>
                )}
            </div>
            {!validRange(range) ? <p role="alert" className="error">Choose valid dates in chronological order.</p>
                : !statement ? <p role="status">Preparing statement…</p> : (
                    <>
                        <div className="statement-preview">
                            <div className="small">{statement.start} – {statement.end}</div>
                            <div className="between"><span>Income</span><b>{fmtCents(statement.incomeCents)}</b></div>
                            <div className="between"><span>Spent</span><b>{fmtCents(statement.spentCents)}</b></div>
                            <div className="between"><span>Net change</span><b>{signedAmount(statement.netCents)}</b></div>
                        </div>
                        {empty ? <p className="muted small">No recorded entries for these dates.</p> : (
                            <p className="small muted">
                                {statement.entries.length} transaction{statement.entries.length === 1 ? "" : "s"} · {" "}
                                {statement.transfers.length} transfer{statement.transfers.length === 1 ? "" : "s"} listed separately
                                {statement.cash.length > 0 && " · Debt activity included separately"}
                            </p>
                        )}
                    </>
                )}
            <div className="report-exports">
                {(["pdf", "xlsx"] as const).map(format => (
                    <button key={format} disabled={!!busy || empty} className={format === "pdf" ? "primary" : ""}
                        onClick={() => download(format)}>
                        {busy === format ? "Creating…" : format === "pdf" ? "Download PDF" : "Download Excel"}
                    </button>
                ))}
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            {statement && statement.categories.length > 0 && (
                <>
                    <h3>Spending by category</h3>
                    {statement.categories.map((category, i) => (
                        <div className="report-line" key={i}>
                            <span>{category.name}</span><b>{fmtCents(category.cents)}</b>
                        </div>
                    ))}
                </>
            )}
        </section>
    );
}
