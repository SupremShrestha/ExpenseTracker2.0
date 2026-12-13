import Sheet from "./Sheet";
import { useSave } from "./useSave";
import { useDb } from "./useDb";
import { parseAmount, isDate, MAX_AMOUNT } from "./validation";
import { useState } from "react";
import { addGoal, updateGoal, deleteGoal, adjustGoal, type Goal } from "./db";

type Props = {
    goal: Goal | null; // null = creating a new goal
    mode: "edit" | "money";
    onClose: () => void;
};

const fmt = (n: number) =>
    n.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

export default function GoalSheet({ goal, mode, onClose }: Props) {
    const db = useDb();
    const [name, setName] = useState(goal?.name ?? "");
    const [target, setTarget] = useState(goal ? String(goal.target) : "");
    const [saved, setSaved] = useState(goal ? String(goal.saved) : "0");
    const [deadline, setDeadline] = useState(goal?.deadline ?? "");
    const [amount, setAmount] = useState("");
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);


    async function saveGoal() {
        const t = parseAmount(target);
        const s = parseAmount(saved || "0");
        if (!name.trim()) return setError("Give the goal a name.");
        if (!Number.isFinite(t) || t <= 0)
            return setError("Target must be above 0.");
        if (!Number.isFinite(s) || s < 0)
            return setError("Enter a valid saved amount of 0 or more.");
        if (deadline && !isDate(deadline)) return setError("Pick a valid deadline.");

        const data = {
            name: name.trim(),
            target: t,
            saved: s,
            deadline: deadline || null,
        };
        if (goal) await updateGoal(db, goal.id, data);
        else await addGoal(db, data);
        onClose();
    }

    async function removeGoal() {
        if (goal && window.confirm(`Delete the goal "${goal.name}"?`)) {
            await deleteGoal(db, goal.id);
            onClose();
        }
    }

    async function move(sign: 1 | -1) {
        const v = parseAmount(amount);
        if (!goal) return;
        if (!Number.isFinite(v) || v <= 0)
            return setError("Enter a valid amount of at least 0.01.");
        if (sign === 1 && goal.saved + v > MAX_AMOUNT)
            return setError("The saved amount would exceed the limit.");
        await adjustGoal(db, goal.id, sign * v);
        onClose();
    }

    // ---------- add / take out money ----------
    if (mode === "money" && goal) {
        return (
            <Sheet onClose={onClose}>
                <form
                    className="sheet"
                    onSubmit={(e) => {
                        e.preventDefault();
                        submit(() => move(1));
                    }}
                >
                    <div className="sheet-handle" />
                    <div className="sheet-title" id="sheet-title">{goal.name}</div>
                    <p className="muted small center" style={{ margin: 0 }}>
                        Saved {fmt(goal.saved)} of {fmt(goal.target)}
                    </p>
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
                    {error && (
                        <p className="error" style={{ margin: 0 }}>
                            {error}
                        </p>
                    )}
                    <div className="sheet-actions">
                        <button type="button" onClick={onClose}>
                            Cancel
                        </button>
                        <button type="button" disabled={saving} onClick={() => submit(() => move(-1))}>
                            Take out
                        </button>
                        <button className="primary" disabled={saving}>Add</button>
                    </div>
                </form>
            </Sheet>
        );
    }

    // ---------- create / edit goal ----------
    return (
        <Sheet onClose={onClose}>
            <form
                className="sheet"
                onSubmit={(event) => {
                    event.preventDefault();
                    submit(saveGoal);
                }}
            >
                <div className="sheet-handle" />
                <div className="sheet-title" id="sheet-title">
                    {goal ? "Edit goal" : "New savings goal"}
                </div>

                <input
                    placeholder="Goal name (e.g. Laptop)"
                    autoFocus
                    value={name}
                    onChange={(e) => {
                        setName(e.target.value);
                        setError("");
                    }}
                />
                <input
                    inputMode="decimal"
                    placeholder="Target amount"
                    value={target}
                    onChange={(e) => {
                        setTarget(e.target.value);
                        setError("");
                    }}
                />
                <label className="muted small">Saved so far</label>
                <input
                    inputMode="decimal"
                    placeholder="0"
                    value={saved}
                    onChange={(e) => {
                        setSaved(e.target.value);
                        setError("");
                    }}
                />
                <label className="muted small">Deadline (optional)</label>
                <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                />

                {error && (
                    <p className="error" style={{ margin: 0 }}>
                        {error}
                    </p>
                )}

                <div className="sheet-actions">
                    {goal && (
                        <button
                            type="button"
                            className="danger"
                            disabled={saving}
                            onClick={() => submit(removeGoal)}
                        >
                            Delete
                        </button>
                    )}
                    <button type="button" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="primary" disabled={saving}>
                        {goal ? "Save" : "Create"}
                    </button>
                </div>
            </form>
        </Sheet>
    );
}
