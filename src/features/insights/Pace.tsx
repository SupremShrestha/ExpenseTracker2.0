import { useId } from "react";
import { useAmounts } from "../privacy/context";
import { shiftMonth } from "../../utils/format";
import { monthStats } from "../../domain/period";
import type { Transaction, Spending } from "../../domain/transactions";

function cumulative(values: number[]) {
    let total = 0;
    return [0, ...values.map(value => total += value)];
}

function PaceChart({ daily, priorDaily }: ReturnType<typeof monthStats>) {
    const gradient = useId();
    const current = cumulative(daily);
    const before = cumulative(priorDaily);
    const peak = Math.max(1, ...current, ...before);
    const width = Math.max(daily.length, priorDaily.length);
    function path(series: number[]) {
        return series.map((value, i) =>
            `${i ? "L" : "M"}${400 * i / width},${104 - value * 100 / peak}`
        ).join(" ");
    }
    return (
        <svg className="pace-chart" viewBox="0 0 400 112" preserveAspectRatio="none" aria-hidden="true">
            <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#fff" stopOpacity=".25" />
                    <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </linearGradient>
            </defs>
            {[4, 54, 104].map(y => <path key={y} d={`M0 ${y}h400`} stroke="#ffffff26" />)}
            <path d={path(current) + ` L${400 * daily.length / width},112 H0 Z`} fill={`url(#${gradient})`} />
            <path d={path(before)} stroke="#aaa" strokeDasharray="4 5" strokeWidth="1.5" fill="none" vectorEffect="non-scaling-stroke" />
            <path d={path(current)} stroke="white" strokeWidth="2.4" fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
    );
}

type Props = {
    month: string;
    today: string;
    rows: Transaction[];
    previous: Spending[];
    catName: (id: string | null) => string;
};

export default function Pace({ month, today, rows, previous, catName }: Props) {
    const { fmtCents, signedAmount } = useAmounts();
    const stats = monthStats(month, today, rows, previous);
    const { elapsed, days, change, increase, compared } = stats;
    if (!elapsed) return <p className="muted center">Choose Calendar to see upcoming payments.</p>;
    const period = (key: string, end: number) =>
        new Date(key + "-01T00:00:00").toLocaleDateString(undefined, { month: "short" }) + ` 1–${end}`;
    const prior = period(shiftMonth(month, -1), compared);
    const delta = stats.spentCents - stats.priorSpent;
    return (
        <section className="pace" aria-label="Spending comparison">
            <div className="pace-title">
                <div>
                    <span>Spent {elapsed < days ? "so far" : "this month"}</span>
                    <h2>{fmtCents(stats.spentCents)}</h2>
                </div>
                {change !== null && (
                    <strong>{delta === 0 ? "Unchanged" : `${change === 0 ? "<1" : Math.abs(change)}% ${delta < 0 ? "less" : "more"}`}</strong>
                )}
            </div>
            {stats.spentCents + stats.priorSpent > 0 && <PaceChart {...stats} />}
            <div className="pace-key">
                <span>{period(month, elapsed)}</span>
                <span>{prior} · {fmtCents(stats.priorSpent)}</span>
            </div>
            <div className="pace-metrics">
                <div>Daily average<b>{fmtCents(stats.average!)}</b></div>
                <div>No-spend days<b>{stats.noSpend}</b></div>
                {stats.projected !== null
                    ? <div>At this pace<b>{fmtCents(stats.projected)}</b></div>
                    : <div>Net change<b>{signedAmount(stats.netCents)}</b></div>}
            </div>
            {stats.projected !== null && <small>Month-end estimate based on {elapsed} day{elapsed === 1 ? "" : "s"} of spending.</small>}
            {increase && <p>Largest increase · {catName(increase.id)} {signedAmount(increase.change)}</p>}
        </section>
    );
}
