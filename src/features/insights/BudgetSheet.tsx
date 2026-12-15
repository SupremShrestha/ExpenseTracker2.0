import { useState } from "react";
import Sheet from "../../components/ui/Sheet";
import { saveBudget, stopped, type BudgetMonth } from "../../database/budgets";
import { asciiDigits, fromCents, parseCents } from "../../domain/money";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { monthLabel } from "../../utils/format";

function whole(value: string) {
    const digits = asciiDigits(value.trim());
    return /^\d*$/.test(digits) ? Number(digits) : NaN;
}

export default function BudgetSheet({ row, close }: { row: BudgetMonth; close: () => void }) {
    const db = useDb();
    const { plan, month } = row;
    const [amount, setAmount] = useState(plan ? String(fromCents(plan.limit_cents)) : "");
    const [rollover, setRollover] = useState(plan?.rollover ?? false);
    const [cut, setCut] = useState(String(plan?.reduce_percent || ""));
    const [days, setDays] = useState(String(plan?.free_days || ""));
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);

    function save() {
        const limit_cents = parseCents(amount);
        const reduce_percent = whole(cut);
        const free_days = whole(days);
        if (!(limit_cents > 0)) return setError("Enter a monthly limit greater than zero.");
        if (!(reduce_percent >= 0 && reduce_percent <= 100)) return setError("Enter a whole percentage from 0 to 100.");
        if (!(free_days >= 0 && free_days <= 31)) return setError("Enter a whole number of days from 0 to 31.");
        submit(async () => {
            await saveBudget(db, month, { limit_cents, rollover, reduce_percent, free_days });
            close();
        });
    }

    function stop() {
        if (!confirm("Stop the budget and challenges from " + monthLabel(month) + " until the next scheduled change?")) return;
        submit(async () => {
            await saveBudget(db, month, stopped);
            close();
        });
    }

    return (
        <Sheet title={plan ? "Edit budget" : "Set monthly budget"} className="budget-sheet" saving={saving}
            error={error} onSave={save} onClose={close} saveLabel="Save budget">
            <small>Starts in {monthLabel(month)} and repeats until the next change. Earlier months stay the same.</small>
            <label>Monthly limit
                <input autoFocus inputMode="decimal" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} />
            </label>
            <label className="check-line">
                <input type="checkbox" checked={rollover} onChange={e => setRollover(e.target.checked)} />
                Roll over unused budget
            </label>
            <small>Bring forward the unused part of last month’s base limit. It expires after one month.</small>
            <b>Monthly challenges</b>
            <div className="budget-fields">
                <label>Spend less (%)<input inputMode="numeric" value={cut} placeholder="Off" onChange={e => setCut(e.target.value)} /></label>
                <label>No-spend days<input inputMode="numeric" value={days} placeholder="Off" onChange={e => setDays(e.target.value)} /></label>
            </div>
            <small>Compare spending with the previous month. Leave either field blank to skip that challenge.</small>
            {plan && <button type="button" className="ghost" disabled={saving} onClick={stop}>Stop budget from this month</button>}
        </Sheet>
    );
}
