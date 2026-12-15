import { alternateDate } from "../../utils/region";
import { useState } from "react";
import { useSchedule, useStatement } from "../../hooks/useStatement";
import { useAmounts } from "../privacy/context";
import { monthDays, monthRange } from "../../domain/period";

function byDate<T extends { date: string }>(rows: T[]) {
    const result = new Map<string, T[]>();
    for (const row of rows) {
        const group = result.get(row.date);
        if (group) group.push(row);
        else result.set(row.date, [row]);
    }
    return result;
}

const label = (date: string) => new Date(date + "T00:00:00").toLocaleDateString(undefined, {
    weekday: "short", month: "short", day: "numeric",
});

export default function Calendar({ month, today }: { month: string; today: string }) {
    const { fmtCents, signedAmount } = useAmounts();
    const [selected, setSelected] = useState("");
    const statement = useStatement(monthRange(month));
    const schedule = useSchedule(month, today);
    if (!statement || !schedule) return <p role="status">Loading calendar…</p>;

    const entries = byDate(statement.entries);
    const transfers = byDate(statement.transfers);
    const cash = byDate(statement.cash);
    const upcoming = byDate(schedule);
    const dates = monthDays(month);
    const offset = new Date(dates[0] + "T00:00:00").getDay();
    const active = selected || (today.startsWith(month) ? today
        : dates.find(date => entries.has(date) || cash.has(date) || transfers.has(date) || upcoming.has(date)) ?? dates[0]);
    const days = dates.map(date => {
        let spent = 0, income = 0;
        for (const row of entries.get(date) ?? []) {
            if (row.kind === "income") income += row.amountCents;
            else spent += row.amountCents;
        }
        return { date, spent, income };
    });
    const peak = Math.max(1, ...days.map(day => day.spent));
    const posted = entries.get(active) ?? [];
    const payments = cash.get(active) ?? [];
    const moves = transfers.get(active) ?? [];
    const due = upcoming.get(active) ?? [];
    const day = days[Number(active.slice(-2)) - 1];
    return (
        <section className="card calendar" aria-label="Financial calendar">
            <div className="calendar-grid">
                {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(name => <small key={name}>{name}</small>)}
                {days.map(({ date, income, spent }, index) => {
                    const planned = upcoming.has(date);
                    const bs = alternateDate(date);
                    const transfer = transfers.has(date) || cash.has(date);
                    // Skip middle grays to keep the day readable in both themes.
                    const intensity = spent / peak;
                    const shade = !spent ? 0 : intensity < .5 ? 12 + intensity * 40 : 52 + intensity * 30;
                    return (
                        <button key={date} type="button" aria-pressed={active === date}
                            aria-current={date === today ? "date" : undefined}
                            aria-label={[label(date), bs, spent && "spent " + fmtCents(spent), income && "income " + fmtCents(income),
                                planned && "scheduled", transfer && (cash.has(date) ? "debt activity" : "transfer")].filter(Boolean).join(", ")}
                            onClick={() => setSelected(date)}
                            style={{
                                gridColumnStart: index === 0 ? offset + 1 : undefined,
                                background: `color-mix(in srgb, var(--text) ${shade}%, var(--surface-2))`,
                                color: intensity >= .5 ? "var(--surface)" : "var(--text)",
                            }}>
                            {index + 1}
                            {bs && <small className="bs-day">{bs.split(" ")[0]}</small>}
                            <span aria-hidden="true">{income > 0 && <i />}{planned && <i className="planned" />}{transfer && "↔"}</span>
                        </button>
                    );
                })}
            </div>
            <div className="calendar-key">
                <span><i className="shade" /> Spending</span>
                <span><i /> Income</span>
                <span><i className="planned" /> Scheduled</span>
                <span>↔ Transfer or debt</span>
            </div>
            <div className="day-detail" aria-live="polite">
                <div className="between"><h3>{label(active)}</h3><b>Net {signedAmount(day.income - day.spent)}</b></div>
                {alternateDate(active) && <small style={{ display: "block" }}>{alternateDate(active)}</small>}
                {posted.length > 0 && <small>Income {fmtCents(day.income)} · Spent {fmtCents(day.spent)}</small>}
                {posted.length + moves.length + payments.length + due.length === 0 && <p className="muted small">No entries for this day.</p>}
                {[...posted, ...due].map(row => (
                    <div key={row.kind + row.id} className="report-line">
                        <div>{row.note || row.category}
                            <small>{"source" in row && row.source === "recurring" && "Scheduled · "}{row.category}{row.wallet && " · " + row.wallet}</small>
                        </div>
                        <b>{signedAmount(row.kind === "income" ? row.amountCents : -row.amountCents)}</b>
                    </div>
                ))}
                {payments.map(row => (
                    <div className="report-line" key={row.id}>
                        <span>{row.name}<small>{row.label} · {row.wallet} · Wallet movement</small></span>
                        <b>{signedAmount(row.change)}</b>
                    </div>
                ))}
                {moves.map(row => (
                    <div className="report-line" key={row.id}>
                        <span>{row.from} → {row.to}<small>Transfer</small></span><b>{fmtCents(row.amountCents)}</b>
                    </div>
                ))}
            </div>
            {schedule.length > 0 && (
                <div className="schedule">
                    <h3>Coming up this month</h3>
                    <small>Scheduled entries are excluded from net totals.</small>
                    {schedule.map(row => (
                        <button key={row.id} className="report-line" onClick={() => setSelected(row.date)}>
                            <span>{label(row.date)} · {row.note || row.category}{row.source !== "recurring" && <small>{row.category}</small>}</span>
                            <b>{signedAmount(row.kind === "income" ? row.amountCents : -row.amountCents)}</b>
                        </button>
                    ))}
                </div>
            )}
        </section>
    );
}
