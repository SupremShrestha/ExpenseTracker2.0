import { useState } from "react";
import { signedCents, type Transaction } from "../../domain/transactions";
import { useSave } from "../../hooks/useSave";
import { useTouchActions } from "../../hooks/useTouchActions";
import { useAmounts } from "../privacy/context";
import CategoryIcon from "./CategoryIcon";
import type { TransactionActions } from "./TransactionSheet";

type Props = { row: Transaction; label: string; detail: string; actions: TransactionActions };

export default function TransactionRow({ row, label, detail, actions }: Props) {
    const { signedAmount } = useAmounts();
    const [revealed, setRevealed] = useState(false);
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);
    const touch = useTouchActions({
        left: () => setRevealed(true),
        right: () => revealed ? setRevealed(false) : actions.edit(row),
        hold: () => actions.duplicate(row),
    });

    return (
        <div className="transaction-line" onKeyDown={event => {
            if (event.key === "Escape") setRevealed(false);
        }}>
            <button className={`row ${row.kind}`} {...(row.splitId ? {} : touch)}
                onContextMenu={event => {
                    if (matchMedia("(pointer: coarse)").matches) event.preventDefault();
                }}
                onClick={() => revealed ? setRevealed(false) : actions.edit(row)}>
                <CategoryIcon name={label} />
                <span className="row-main">
                    <span className="row-title">{row.note || label}</span>
                    {detail && <span className="muted small">{detail}</span>}
                </span>
                <span className="row-amt">{signedAmount(signedCents(row))}</span>
            </button>
            {revealed && (
                <button className="row-delete" disabled={saving}
                    onClick={() => submit(() => actions.remove(row))}>Delete</button>
            )}
            {error && <p role="alert" className="error">{error}</p>}
        </div>
    );
}
