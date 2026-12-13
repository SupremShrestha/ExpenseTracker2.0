import Sheet from "./Sheet";
import { useSave } from "./useSave";
import { useDb } from "./useDb";
import { parseAmount, isDate } from "./validation";
import { useState } from "react";
import {
    addIncome,
    updateIncome,
    deleteIncome,
    today,
    type Income,
} from "./db";

type Props = {
    editing: Income | null; // null = adding new income
    onClose: () => void;
};

export default function IncomeSheet({ editing, onClose }: Props) {
    const db = useDb();
    const [amount, setAmount] = useState(editing ? String(editing.amount) : "");
    const [note, setNote] = useState(editing?.note ?? "");
    const [date, setDate] = useState(editing?.received_on ?? today());
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);


    async function save() {
        const value = parseAmount(amount);
        if (!Number.isFinite(value) || value <= 0)
            return setError("Enter a valid amount of at least 0.01.");
        if (!isDate(date)) return setError("Pick a date.");

        const data = {
            amount: value,
            note: note.trim(),
            received_on: date,
        };
        if (editing) await updateIncome(db, editing.id, data);
        else await addIncome(db, data);
        onClose();
    }

    async function remove() {
        if (!editing) return;
        if (window.confirm("Delete this income entry?")) {
            await deleteIncome(db, editing.id);
            onClose();
        }
    }

    return (
        <Sheet onClose={onClose}>
            <form
                className="sheet"
                onSubmit={(event) => {
                    event.preventDefault();
                    submit(save);
                }}
            >
                <div className="sheet-handle" />
                <div className="sheet-title" id="sheet-title">
                    {editing ? "Edit income" : "Add income"}
                </div>

                <input
                    className="amount-input" aria-label="Amount"
                    inputMode="decimal"
                    placeholder="0.00"
                    autoFocus
                    value={amount}
                    onChange={(e) => {
                        setAmount(e.target.value);
                        setError("");
                    }}
                />
                <input
                    placeholder="Source (e.g. Salary, Freelance)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                />
                <input
                    type="date" aria-label="Date received"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                />

                {error && (
                    <p className="error" style={{ margin: 0 }}>
                        {error}
                    </p>
                )}

                <div className="sheet-actions">
                    {editing && (
                        <button
                            type="button"
                            className="danger"
                            disabled={saving}
                            onClick={() => submit(remove)}
                        >
                            Delete
                        </button>
                    )}
                    <button type="button" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="primary" disabled={saving}>
                        {editing ? "Save" : "Add"}
                    </button>
                </div>
            </form>
        </Sheet>
    );
}
