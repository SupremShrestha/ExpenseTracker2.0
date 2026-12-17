import LazySection from "../../components/ui/LazySection";
import { lazy, useState } from "react";
import { useCategoryLookup, useExpenses, useTransactions } from "../../hooks/useData";
import MonthNav from "../../components/ui/MonthNav";
import Budgets from "./Budgets";
import MonthlyBudget from "./MonthlyBudget";
import Pace from "./Pace";
import Calendar from "./Calendar";
import Forecast from "./Forecast";
import Reports from "./Reports";
import { shiftMonth } from "../../utils/format";
import "./insights.css";

const Charts = lazy(() => import("./Charts"));
const Yearly = lazy(() => import("./Yearly"));

const views = ["Summary", "Budget", "Forecast", "Calendar", "Reports"] as const;

export default function Insights({
    month,
    setMonth,
    date,
    target,
}: {
    target?: "budget" | "week" | "month";
    date: string;
    month: string;
    setMonth: (m: string) => void;
}) {
    const [view, setView] = useState<typeof views[number]>(target === "budget" ? "Budget" : target ? "Reports" : "Summary");
    return (
        <>
            <div className="insight-tabs" role="group" aria-label="Insights view">
                {views.map(tab => (
                    <button key={tab} aria-pressed={tab === view} onClick={() => setView(tab)}>{tab}</button>
                ))}
            </div>
            {(view === "Summary" || view === "Budget" || view === "Calendar") && <MonthNav month={month} onChange={setMonth} />}
            {view === "Budget" && <MonthlyBudget key={month} month={month} today={date} setMonth={setMonth} />}
            {view === "Summary" && <Summary month={month} today={date} />}
            {view === "Calendar" && <Calendar key={month} month={month} today={date} />}
            {view === "Forecast" && <Forecast today={date} />}
            {view === "Reports" && <Reports month={month} today={date} initialWeek={target === "week"} />}
        </>
    );
}

function Summary({ month, today }: { month: string; today: string }) {
    const [year, setYear] = useState(() => Number(month.slice(0, 4)));
    const [yearlyOpen, setYearlyOpen] = useState(false);
    const rows = useTransactions(month);
    const previous = useExpenses(shiftMonth(month, -1));
    const { categories, catName } = useCategoryLookup();
    const hasBudgets = categories.some(c => (c.budget ?? 0) > 0);
    if (!rows || !previous) return <p role="status">Loading summary…</p>;
    const expenses = rows.filter(row => row.kind === "expense");

    return (
        <>
            <Pace month={month} today={today} rows={rows} previous={previous} catName={catName} />
            {hasBudgets ? (
                <div className="card">
                    <Budgets expenses={expenses} categories={categories} />
                </div>
            ) : (
                <p className="muted small center">
                    Set monthly budgets under Settings → Categories to track
                    them here.
                </p>
            )}

            {expenses.length > 0 ? (
                <div className="card">
                    <LazySection>
                        <Charts
                            month={month}
                            expenses={expenses}
                            catName={catName}
                        />
                    </LazySection>
                </div>
            ) : (
                <p className="muted center">
                    No expenses this month, so there's nothing to chart yet.
                </p>
            )}

            <details
                style={{ margin: "16px 0" }}
                onToggle={(event) => setYearlyOpen(event.currentTarget.open)}
            >
                <summary><b>Yearly overview</b></summary>
                {yearlyOpen && (
                    <LazySection>
                        <Yearly year={year} setYear={setYear} catName={catName} />
                    </LazySection>
                )}
            </details>
        </>
    );
}
