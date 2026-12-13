import type { Expense } from "./db";
import { useCategoryLookup, useExpenses } from "./useData";
import { categoryShade, fmt } from "./format";
import Flow from "./Flow";
import SpendingChart from "./SpendingChart";
import MonthNav from "./MonthNav";
import Income from "./Income";
import TransactionList from "./TransactionList";

const RECENT = 6;

type Props = {
    month: string;
    setMonth: (m: string) => void;
    onEdit: (e: Expense) => void;
    onSeeAll: () => void;
};

export default function Home({ month, setMonth, onEdit, onSeeAll }: Props) {
    const expenses = useExpenses(month) ?? [];
    const lookup = useCategoryLookup();
    const { catName } = lookup;

    const total = expenses.reduce((s, e) => s + e.amount, 0);
    const byCategory = new Map<string | null, number>();
    for (const e of expenses) {
        byCategory.set(
            e.category_id,
            (byCategory.get(e.category_id) ?? 0) + e.amount,
        );
    }

    const breakdown = [...byCategory].sort((a, b) => b[1] - a[1]);

    return (
        <>
            <div className="dashboard-grid">
                <section className="statement">
                    <Flow />
                    <MonthNav month={month} onChange={setMonth} />
                    <div className="eyebrow">Total spent</div>
                    <div className="spent" aria-live="polite">{fmt(total)}</div>
                    <Income month={month} spent={total} />
                </section>
                <SpendingChart key={month} month={month} expenses={expenses} />
            </div>

            <div className="ledger dashboard-grid">
                <section className="panel">
                    <div className="between section-heading">
                        <h2>Recent expenses</h2>
                        <button className="link" onClick={onSeeAll}>View all ↗</button>
                    </div>
                    {expenses.length === 0 ? (
                        <p className="empty">Add your first expense to see it here.</p>
                    ) : (
                        <TransactionList compact lookup={lookup} expenses={expenses.slice(0, RECENT)} onSelect={onEdit} />
                    )}
                </section>
                <section className="panel">
                    <h2>Spending by category</h2>
                    {breakdown.length === 0 && <p className="empty">Your spending breakdown will appear here.</p>}
                    {total > 0 && (
                        <div className="shares" aria-hidden="true">
                            {breakdown.map(([id, sum], rank) => (
                                <span key={id ?? "none"} style={{ flex: sum, background: categoryShade(rank) }} />
                            ))}
                        </div>
                    )}
                    {breakdown.map(([id, sum], rank) => (
                        <div className="breakdown" key={id ?? "none"}>
                            <i className="swatch" style={{ background: categoryShade(rank) }} />
                            <span>{catName(id)}</span>
                            <small>{total ? Math.round(sum * 100 / total) : 0}%</small>
                            <b>{fmt(sum)}</b>
                        </div>
                    ))}
                </section>
            </div>
        </>
    );
}
