import { useDb } from "./useDb";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { type Income as IncomeRow } from "./db";
import IncomeSheet from "./IncomeSheet";

import { fmt } from "./format";

export default function Income({
    month,
    spent,
}: {
    month: string;
    spent: number;
}) {
    const db = useDb();
    const [sheet, setSheet] = useState<{ editing: IncomeRow | null } | null>(
        null,
    );

    const rows =
        useLiveQuery(
            () =>
                db.income
                    .where("received_on")
                    .between(`${month}-01`, `${month}-32`)
                    .toArray()
                    .then((rows) => rows.filter((i) => !i.deleted_at).reverse()),
            [db, month],
        ) ?? [];

    const total = rows.reduce((s, r) => s + r.amount, 0);
    const net = total - spent;
    const rate = total > 0 ? Math.round((net / total) * 100) : null;

    return (
        <>
            <div className="figures">
                <div>
                    <span className="eyebrow">Income</span>
                    <strong>{fmt(total)}</strong>
                </div>
                <div>
                    <span className="eyebrow">Saved</span>
                    <strong className={net < 0 ? "negative" : "positive"}>{fmt(net)}</strong>
                </div>
                <div>
                    <span className="eyebrow">Savings rate</span>
                    <strong>{rate === null ? "—" : `${rate}%`}</strong>
                </div>
            </div>
            <div className="income-tools">
                <button className="add-income" onClick={() => setSheet({ editing: null })}>+ Add income</button>
                {rows.length > 0 && (
                    <details className="income-entries">
                        <summary>View income ({rows.length})</summary>
                        <div className="rows">
                            {rows.map(row => (
                                <button className="row" key={row.id} onClick={() => setSheet({ editing: row })}>
                                    <span className="row-main">
                                        <span className="row-title">{row.note || "Income"}</span>
                                        <span className="muted small">{row.received_on}</span>
                                    </span>
                                    <span className="row-amt positive">+{fmt(row.amount)}</span>
                                </button>
                            ))}
                        </div>
                    </details>
                )}
            </div>
            {sheet && (
                <IncomeSheet editing={sheet.editing} onClose={() => setSheet(null)} />
            )}
        </>
    );
}
