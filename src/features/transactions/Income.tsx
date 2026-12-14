import type { Transaction, summarize } from "../../domain/transactions";
import { useAmounts } from "../privacy/context";

type Props = {
    rows: Transaction[];
    totals: ReturnType<typeof summarize>;
    onAdd: () => void;
    onEdit: (entry: Transaction) => void;
};

export default function Income({ rows, totals, onAdd, onEdit }: Props) {
    const { fmtCents } = useAmounts();
    const { incomeCents: total, netCents: net } = totals;
    const rate = total > 0 ? Math.round((net / total) * 100) : null;

    return (
        <>
            <div className="figures">
                <div>
                    <span className="eyebrow">Income</span>
                    <strong>{fmtCents(total)}</strong>
                </div>
                <div>
                    <span className="eyebrow">Saved</span>
                    <strong className={net < 0 ? "negative" : "positive"}>{fmtCents(net)}</strong>
                </div>
                <div>
                    <span className="eyebrow">Savings rate</span>
                    <strong>{rate === null ? "—" : `${rate}%`}</strong>
                </div>
            </div>
            <div className="income-tools">
                <button className="add-income" onClick={onAdd}>+ Add income</button>
                {rows.length > 0 && (
                    <details className="income-entries">
                        <summary>View income ({rows.length})</summary>
                        <div className="rows">
                            {rows.map(row => (
                                <button className="row" key={row.id} onClick={() => onEdit(row)}>
                                    <span className="row-main">
                                        <span className="row-title">{row.note || "Income"}</span>
                                        <span className="muted small">{row.date}</span>
                                    </span>
                                    <span className="row-amt positive">+{fmtCents(row.amountCents)}</span>
                                </button>
                            ))}
                        </div>
                    </details>
                )}
            </div>
        </>
    );
}
