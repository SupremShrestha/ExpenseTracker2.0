import { spendingWeek } from "./expenses";
import { useMemo, useState } from "react";
import { today, type Expense } from "./db";
import { fmt } from "./format";

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export default function SpendingChart({ month, expenses }: { month: string; expenses: Expense[] }) {
    const [offset, setOffset] = useState(0);
    const { start, last, days } = spendingWeek(month, today(), offset);
    const [selected, setSelected] = useState<number | null>(null);

    const totals = useMemo(() => {
        const cents = Array<number>(last + 1).fill(0);
        for (const row of expenses) cents[Number(row.spent_on.slice(8))] += Math.round(row.amount * 100);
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
                {fmt((selected === null ? total : values[selected]) / 100)}
                <span>{selected === null ? "7 days" : shortDate.format(days[selected])}</span>
            </div>
            <div className="bars">
                {days.map((date, i) => (
                    <button key={i} className="bar" aria-pressed={selected === i}
                        onClick={() => setSelected(selected === i ? null : i)}
                        aria-label={`${shortDate.format(date)}, ${fmt(values[i] / 100)}`}
                        title={fmt(values[i] / 100)}>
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
