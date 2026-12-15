import { BudgetShortcut } from "../insights/MonthlyBudget";
import type { TransactionActions } from "../transactions/TransactionSheet";
import Wallets from "../wallets/Wallets";
import { spendingByCategory, summarize } from "../../domain/transactions";
import { useCategoryLookup, useReceiptIds, useTransactions } from "../../hooks/useData";
import { useAmounts } from "../privacy/context";
import { categoryShade } from "../../utils/format";
import Flow from "../../components/brand/Flow";
import SpendingChart from "./SpendingChart";
import MonthNav from "../../components/ui/MonthNav";
import Income from "../transactions/Income";
import TransactionList from "../transactions/TransactionList";

const RECENT = 6;

type Props = {
    month: string;
    setMonth: (m: string) => void;
    onAddIncome: () => void;
    actions: TransactionActions;
    date: string;
    onBudget: () => void;
    onSeeAll: () => void;
};

export default function Home({ month, setMonth, actions, onAddIncome, onSeeAll, date, onBudget }: Props) {
    const { fmtCents } = useAmounts();
    const receipts = useReceiptIds();
    const rows = useTransactions(month) ?? [];
    const expenses = rows.filter(row => row.kind === "expense");
    const income = rows.filter(row => row.kind === "income");
    const lookup = useCategoryLookup();
    const { catName } = lookup;

    const totals = summarize(rows);
    const total = totals.spentCents;
    const byCategory = spendingByCategory(expenses);
    const breakdown = [...byCategory].sort((a, b) => b[1] - a[1]);

    return (
        <>
            <div className="dashboard-grid">
                <section className="statement">
                    <Flow />
                    <MonthNav month={month} onChange={setMonth} />
                    <div className="eyebrow">Total spent</div>
                    <div className="spent" aria-live="polite">{fmtCents(total)}</div>
                    <Income rows={income} totals={totals} onAdd={onAddIncome} onEdit={actions.edit} />
                </section>
                <SpendingChart key={month} month={month} expenses={expenses} />
            </div>

            {month === date.slice(0, 7) && <BudgetShortcut today={date} open={onBudget} />}
            <Wallets />

            <div className="ledger dashboard-grid">
                <section className="panel">
                    <div className="between section-heading">
                        <h2>Recent activity</h2>
                        <button className="link" onClick={onSeeAll}>View all ↗</button>
                    </div>
                    {rows.length === 0 ? (
                        <p className="empty">Add an expense or income to see it here.</p>
                    ) : (
                        <TransactionList receipts={receipts} compact lookup={lookup} rows={rows.slice(0, RECENT)} actions={actions} />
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
                            <b>{fmtCents(sum)}</b>
                        </div>
                    ))}
                </section>
            </div>
        </>
    );
}
