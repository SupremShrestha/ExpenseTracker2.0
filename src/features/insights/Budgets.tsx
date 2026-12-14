import { spendingByCategory, type Spending } from "../../domain/transactions";
import { toCents } from "../../domain/money";
import { useAmounts } from "../privacy/context";
import type { Category } from "../../database/schema";

const barColor = (spent: number, budget: number) =>
    spent > budget ? "var(--danger)" : spent * 5 >= budget * 4 ? "var(--muted)" : "var(--text)";

function Bar({
    label,
    spent,
    budget,
}: {
    label: string;
    spent: number;
    budget: number;
}) {
    const { fmtCents } = useAmounts();
    const pct = spent * 100 / budget;
    const diff = budget - spent;
    const status = diff < 0 ? `${fmtCents(-diff)} over` : diff === 0 ? "Limit reached" : `${fmtCents(diff)} left`;
    return (
        <div className="budget-item">
            <div className="between">
                <span>{label}</span>
                <b style={{ color: barColor(spent, budget) }}>{status}</b>
            </div>
            <div className="budget-track">
                <div style={{ width: Math.min(100, pct) + "%", background: barColor(spent, budget) }} />
            </div>
            <small className="between">
                <span>{fmtCents(spent)} of {fmtCents(budget)}</span>
                <span>{Math.floor(pct)}% used</span>
            </small>
        </div>
    );
}

export default function Budgets({
    expenses,
    categories,
}: {
    expenses: Spending[];
    categories: Category[];
}) {
    const budgeted = categories.filter(c => toCents(c.budget ?? 0) > 0);
    if (budgeted.length === 0) return null;

    const spentBy = spendingByCategory(expenses);

    const rows = budgeted
        .map((c) => ({
            id: c.id,
            name: c.name,
            budget: toCents(c.budget ?? 0),
            spent: spentBy.get(c.id) ?? 0,
        }))
        .sort((a, b) => b.spent / b.budget - a.spent / a.budget);

    const totalBudget = rows.reduce((s, r) => s + r.budget, 0);
    const totalSpent = rows.reduce((s, r) => s + r.spent, 0);

    return (
        <section>
            <h3>Budgets</h3>
            <Bar
                label="All budgeted categories"
                spent={totalSpent}
                budget={totalBudget}
            />
            {rows.map((r) => (
                <Bar
                    key={r.id}
                    label={r.name}
                    spent={r.spent}
                    budget={r.budget}
                />
            ))}
        </section>
    );
}
