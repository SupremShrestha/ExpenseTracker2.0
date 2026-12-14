import { toCents, MAX_CENTS } from "../../domain/money";
import AmountInput from "../../components/ui/AmountInput";
import { useAmounts } from "../privacy/context";
import Sheet from "../../components/ui/Sheet";
import { useSave } from "../../hooks/useSave";
import { useDb } from "../../hooks/useDb";
import { parseAmount, isDate } from "../../utils/validation";
import { useState } from "react";
import { addGoal, updateGoal, deleteGoal, adjustGoal } from "../../database/writes";
import type { Goal } from "../../database/schema";

type Props = {
    goal: Goal | null; // null = creating a new goal
    mode: "edit" | "money";
    onClose: () => void;
};

export default function GoalSheet({ goal, mode, onClose }: Props) {
    const { fmt } = useAmounts();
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
        if (sign === 1 && toCents(goal.saved) + toCents(v) > MAX_CENTS)
            return setError("The saved amount would exceed the limit.");
        await adjustGoal(db, goal.id, sign * v);
        onClose();
    }

    if (mode === "money" && goal) {
        return (
            <Sheet
                title={goal.name}
                error={error}
                saving={saving}
                onClose={onClose}
                onSave={() => submit(() => move(1))}
                saveLabel="Add"
                secondaryAction={
                    <button type="button" disabled={saving} onClick={() => submit(() => move(-1))}>
                        Take out
                    </button>
                }
            >
                <p className="muted small center" style={{ margin: 0 }}>
                    Saved {fmt(goal.saved)} of {fmt(goal.target)}
                </p>
                <AmountInput value={amount} onChange={value => {
                    setAmount(value);
                    setError("");
                }} />
            </Sheet>
        );
    }

    return (
        <Sheet
            title={goal ? "Edit goal" : "New savings goal"}
            error={error}
            saving={saving}
            onClose={onClose}
            onSave={() => submit(saveGoal)}
            onDelete={goal ? () => submit(removeGoal) : undefined}
            saveLabel={goal ? "Save" : "Create"}
        >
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
        </Sheet>
    );
}
