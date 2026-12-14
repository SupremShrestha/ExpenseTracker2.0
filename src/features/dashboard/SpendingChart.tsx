import { spendingWeek } from "./spendingWeek";
import { useMemo, useState } from "react";
import { today } from "../../utils/dates.ts";
import type { Spending } from "../../domain/transactions";
import { useAmounts } from "../privacy/context";

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export default function SpendingChart({ month, expenses }: { month: string; expenses: Spending[] }) {
    const { fmtCents } = useAmounts();
    const [offset, setOffset] = useState(0);
    const { start, last, days } = spendingWeek(month, today(), offset);
    const [selected, setSelected] = useState<number | null>(null);

    const totals = useMemo(() => {
        const cents = Array<number>(last + 1).fill(0);
        for (const row of expenses) cents[Number(row.date.slice(8))] += row.amountCents;
        return cents;
    }, [last, expenses]);

    const values = totals.slice(start, start + 7);
    const peak = Math.max(1, ...values);
    const total = values.reduce((sum, value) => sum + value, 0);

    function move(delta: number) {
        setOffset(value => value + delta);
        setSelected(null);
    }

    return (
        <section className="week panel" aria-label="Daily spending">
            <div className="between">
                <h2>Daily spending</h2>
                <div className="range">
                    <button aria-label="Previous seven days" disabled={start === 1} onClick={() => move(-1)}>‹</button>
                    <span>{shortDate.format(days[0])} – {shortDate.format(days[6])}</span>
                    <button aria-label="Next seven days" disabled={start + 6 === last} onClick={() => move(1)}>›</button>
                </div>
            </div>
            <div className="week-value" aria-live="polite">
                {fmtCents(selected === null ? total : values[selected])}
                <span>{selected === null ? "7 days" : shortDate.format(days[selected])}</span>
            </div>
            <div className="bars">
                {days.map((date, i) => (
                    <button key={i} className="bar" aria-pressed={selected === i}
                        onClick={() => setSelected(selected === i ? null : i)}
                        aria-label={`${shortDate.format(date)}, ${fmtCents(values[i])}`}
                        title={fmtCents(values[i])}>
                        <span className="column">
                            <span style={{ height: `${100 * values[i] / peak}%` }} />
                        </span>
                        {weekday.format(date)}
                    </button>
                ))}
            </div>
        </section>
    );
}
