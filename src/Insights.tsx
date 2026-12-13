import LazySection from "./LazySection";
import { lazy, useState } from "react";
import { useCategoryLookup, useExpenses } from "./useData";
import MonthNav from "./MonthNav";
import Budgets from "./Budgets";

const Charts = lazy(() => import("./Charts"));
const Yearly = lazy(() => import("./Yearly"));

export default function Insights({
    month,
    setMonth,
}: {
    month: string;
    setMonth: (m: string) => void;
}) {
    const [year, setYear] = useState(() => new Date().getFullYear());
    const [yearlyOpen, setYearlyOpen] = useState(false);
    const expenses = useExpenses(month) ?? [];
    const { categories, catName } = useCategoryLookup();
    const hasBudgets = categories.some((c) => (c.budget ?? 0) > 0);

    return (
        <>
            <MonthNav month={month} onChange={setMonth} />

            <div className="card">
                <Budgets expenses={expenses} categories={categories} />
            </div>
            {!hasBudgets && (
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
