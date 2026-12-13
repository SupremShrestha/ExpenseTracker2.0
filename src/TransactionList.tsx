import CategoryIcon from "./CategoryIcon";
import { memo } from "react";
import type { Expense } from "./db";
import type { useCategoryLookup } from "./useData";
import { fmt, createDayLabel } from "./format";

type Props = {
    compact?: boolean;
    lookup: ReturnType<typeof useCategoryLookup>;
    expenses: Expense[]; // already sorted newest first
    onSelect: (e: Expense) => void;
};

function TransactionList({ expenses, onSelect, lookup, compact }: Props) {
    const { catName } = lookup;

    const dayLabel = createDayLabel();
    const groups: { date: string; rows: Expense[]; total: number }[] = [];
    for (const e of expenses) {
        const last = groups[groups.length - 1];
        if (last && last.date === e.spent_on) {
            last.rows.push(e);
            last.total += e.amount;
        } else {
            groups.push({ date: e.spent_on, rows: [e], total: e.amount });
        }
    }

    return (
        <>
            {groups.map((g) => (
                <div className="daygroup" key={g.date}>
                    {!compact && <div className="dayhead">
                        <span>{dayLabel(g.date)}</span>
                        <span>{fmt(g.total)}</span>
                    </div>}
                    <div className="rows">
                        {g.rows.map((e) => (
                            <button
                                className="row"
                                key={e.id}
                                onClick={() => onSelect(e)}
                            >
                                <CategoryIcon name={catName(e.category_id)} />
                                <span className="row-main">
                                    <span className="row-title">{e.note || catName(e.category_id)}</span>
                                    {(e.note || compact) && (
                                        <span className="muted small">
                                            {e.note && catName(e.category_id)}
                                            {compact && e.note && " · "}
                                            {compact && dayLabel(e.spent_on)}
                                        </span>
                                    )}
                                </span>
                                <span className="row-amt">−{fmt(e.amount)}</span>
                            </button>
                        ))}
                    </div>
                </div>
            ))}
        </>
    );
}

export default memo(TransactionList);
