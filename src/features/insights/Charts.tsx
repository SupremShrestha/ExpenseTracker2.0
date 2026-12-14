import { usePrivacy } from "../privacy/context";
import { spendingByCategory, type Spending } from "../../domain/transactions";
import { fromCents } from "../../domain/money";
import { categoryShade } from "../../utils/format";
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer,
    CartesianGrid,
    Cell,
} from "recharts";

const tick = { fill: "currentColor", fontSize: 12 };

type Props = {
    month: string; // 'YYYY-MM'
    expenses: Spending[];
    catName: (id: string | null) => string;
};

export default function Charts({ month, expenses, catName }: Props) {
    const { hidden } = usePrivacy();
    if (hidden) return <small>Show amounts to see detailed charts.</small>;
    if (expenses.length === 0) return null;

    const [y, m] = month.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const daily = Array.from({ length: daysInMonth }, (_, i) => ({
        day: i + 1,
        total: 0,
    }));
    const cats = spendingByCategory(expenses);

    for (const e of expenses) {
        const d = Number(e.date.slice(8, 10));
        if (daily[d - 1]) daily[d - 1].total += e.amountCents;
    }

    const byCat = [...cats]
        .map(([id, total]) => ({
            name: catName(id),
            total: fromCents(total),
        }))
        .sort((a, b) => b.total - a.total);
    const byDay = daily.map((d) => ({ ...d, total: fromCents(d.total) }));

    return (
        <section>
            <h3>By category</h3>
            <div
                style={{
                    width: "100%",
                    height: Math.max(120, byCat.length * 36),
                }}
            >
                <ResponsiveContainer>
                    <BarChart
                        data={byCat}
                        layout="vertical"
                        margin={{ left: 0, right: 16 }}
                    >
                        <XAxis type="number" hide />
                        <YAxis
                            type="category"
                            dataKey="name"
                            width={90}
                            tick={tick}
                            axisLine={false}
                            tickLine={false}
                        />
                        <Tooltip
                            cursor={{ fill: "rgba(128,128,128,0.15)" }}
                            contentStyle={{ color: "#111" }}
                        />
                        <Bar isAnimationActive={false} dataKey="total" radius={[0, 4, 4, 0]}>
                            {byCat.map((_, i) => (
                                <Cell
                                    key={i}
                                    fill={categoryShade(i)}
                                />
                            ))}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>

            <h3>By day</h3>
            <div style={{ width: "100%", height: 180 }}>
                <ResponsiveContainer>
                    <BarChart data={byDay} margin={{ left: -16, right: 8 }}>
                        <CartesianGrid
                            vertical={false}
                            stroke="currentColor"
                            strokeOpacity={0.15}
                        />
                        <XAxis
                            dataKey="day"
                            tick={tick}
                            interval={2}
                            axisLine={false}
                            tickLine={false}
                        />
                        <YAxis tick={tick} axisLine={false} tickLine={false} />
                        <Tooltip
                            cursor={{ fill: "rgba(128,128,128,0.15)" }}
                            contentStyle={{ color: "#111" }}
                            labelFormatter={(d) => `Day ${d}`}
                        />
                        <Bar isAnimationActive={false}
                            dataKey="total"
                            fill="var(--text)"
                            radius={[3, 3, 0, 0]}
                        />
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </section>
    );
}
