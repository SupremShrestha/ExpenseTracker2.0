import { usePrivacy } from "../privacy/context";
import { spendingByCategory } from "../../domain/transactions";
import { fromCents } from "../../domain/money";
import { useYearExpenses } from "../../hooks/useData";
import { useAmounts } from "../privacy/context";
import { categoryShade } from "../../utils/format";
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer,
    CartesianGrid,
} from "recharts";
import { today } from "../../utils/dates.ts";

const MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
];
const tick = { fill: "currentColor", fontSize: 12 };

export default function Yearly({ year, setYear, catName }: {
    year: number;
    setYear: (year: number) => void;
    catName: (id: string | null) => string;
}) {
    const { fmtCents } = useAmounts();
    const { hidden } = usePrivacy();
    const expenses = useYearExpenses(year);

    if (!expenses) return <p role="status">Loading expenses…</p>;

    const monthly = MONTHS.map((label) => ({ label, total: 0 }));
    let total = 0;
    const cats = spendingByCategory(expenses);
    for (const e of expenses) {
        total += e.amountCents;
        const m = Number(e.date.slice(5, 7)) - 1;
        if (monthly[m]) monthly[m].total += e.amountCents;
    }

    const nowYear = Number(today().slice(0, 4));
    const nowMonth = Number(today().slice(5, 7));
    const monthsCounted = year < nowYear ? 12 : year === nowYear ? nowMonth : 0;
    const average = monthsCounted ? Math.round(total / monthsCounted) : 0;
    const peak = monthly.reduce(
        (a, b) => (b.total > a.total ? b : a),
        monthly[0],
    );

    const catRows = [...cats]
        .map(([id, sum]) => {
            return {
                name: catName(id),
                total: sum,
            };
        })
        .sort((a, b) => b.total - a.total);

    const chartData = monthly.map((m) => ({ ...m, total: fromCents(m.total) }));

    return (
        <div style={{ marginTop: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <button onClick={() => setYear(year - 1)}>‹</button>
                <b>{year}</b>
                <button onClick={() => setYear(year + 1)}>›</button>
            </div>

            {total === 0 ? (
                <p>No expenses in {year}.</p>
            ) : (
                <>
                    <p style={{ margin: "12px 0 4px" }}>
                        <b>Total: {fmtCents(total)}</b>
                    </p>
                    <p style={{ margin: "0 0 12px", fontSize: 14 }}>
                        Average per month: {fmtCents(average)} · Highest
                        month: {peak.label} ({fmtCents(peak.total)})
                    </p>

                    {!hidden && <div style={{ width: "100%", height: 200 }}>
                        <ResponsiveContainer>
                            <BarChart
                                data={chartData}
                                margin={{ left: -16, right: 8 }}
                            >
                                <CartesianGrid
                                    vertical={false}
                                    stroke="currentColor"
                                    strokeOpacity={0.15}
                                />
                                <XAxis
                                    dataKey="label"
                                    tick={tick}
                                    axisLine={false}
                                    tickLine={false}
                                />
                                <YAxis
                                    tick={tick}
                                    axisLine={false}
                                    tickLine={false}
                                />
                                <Tooltip
                                    cursor={{
                                        fill: "rgba(128,128,128,0.15)",
                                    }}
                                    contentStyle={{ color: "#111" }}
                                />
                                <Bar isAnimationActive={false}
                                    dataKey="total"
                                    fill="var(--text)"
                                    radius={[3, 3, 0, 0]}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>}

                    <h4>By category</h4>
                    <div style={{ display: "grid", gap: 8 }}>
                        {catRows.map((r, rank) => {
                            const pct = (r.total / total) * 100;
                            return (
                                <div key={r.name}>
                                    <div
                                        style={{
                                            display: "flex",
                                            justifyContent: "space-between",
                                            fontSize: 14,
                                        }}
                                    >
                                        <span>{r.name}</span>
                                        <span>
                                            {fmtCents(r.total)} ·{" "}
                                            {pct.toFixed(0)}%
                                        </span>
                                    </div>
                                    <div
                                        style={{
                                            height: 6,
                                            borderRadius: 3,
                                            background:
                                                "rgba(128,128,128,0.25)",
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: `${pct}%`,
                                                height: "100%",
                                                borderRadius: 3,
                                                background:
                                                    categoryShade(rank),
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
}
