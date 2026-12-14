import WalletSelect from "../wallets/WalletSelect";
import { useWallets } from "../../hooks/useWallets";
import { useCategoryLookup, useRules } from "../../hooks/useData";
import { useSave } from "../../hooks/useSave";
import { useDb } from "../../hooks/useDb";
import { parseAmount, isDate } from "../../utils/validation";
import { useRef, useState } from "react";
import { addRecurring, updateRecurring, deleteRecurring } from "../../database/writes";
import { today } from "../../utils/dates.ts";
import type { Recurring as Rule } from "../../database/schema";
import { useAmounts } from "../privacy/context";

type Kind = "expense" | "income";

export default function Recurring() {
    const { fmt } = useAmounts();
    const db = useDb();
    const wallets = useWallets();
    const [wallet, setWallet] = useState("");
    const [editingId, setEditingId] = useState<string | null>(null);
    const [kind, setKind] = useState<Kind>("expense");
    const [amount, setAmount] = useState("");
    const [note, setNote] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [day, setDay] = useState("1");
    const [startsOn, setStartsOn] = useState(today());
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);
    const formRef = useRef<HTMLDivElement>(null);

    const { categories, catName } = useCategoryLookup();
    const rules = useRules();

    function reset() {
        setEditingId(null);
        setWallet("");
        setKind("expense");
        setAmount("");
        setNote("");
        setCategoryId("");
        setDay("1");
        setStartsOn(today());
        setError("");
    }

    function startEdit(r: Rule) {
        setEditingId(r.id);
        setWallet(r.wallet_id ?? "");
        setKind(r.kind === "income" ? "income" : "expense");
        setAmount(String(r.amount));
        setNote(r.note);
        setCategoryId(r.category_id ?? "");
        setDay(String(r.day_of_month));
        setStartsOn(r.starts_on);
        setError("");
        formRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "center",
        });
    }

    async function save() {
        const value = parseAmount(amount);
        const d = Number(day);
        if (!Number.isFinite(value) || value <= 0)
            return setError("Enter a valid amount of at least 0.01.");
        if (!Number.isInteger(d) || d < 1 || d > 31)
            return setError("Day must be between 1 and 31.");
        if (!isDate(startsOn)) return setError("Pick a start date.");

        const data = {
            wallet_id: wallet || null,
            amount: value,
            note: note.trim(),
            category_id: kind === "income" ? null : categoryId || null,
            day_of_month: d,
            starts_on: startsOn,
        };
        if (editingId) await updateRecurring(db, editingId, data);
        else await addRecurring(db, { ...data, kind });
        reset();
    }

    async function remove(r: Rule) {
        if (
            window.confirm(
                `Stop "${r.note || fmt(r.amount)}"? Entries already created will stay.`,
            )
        ) {
            await deleteRecurring(db, r.id);
            if (editingId === r.id) reset();
        }
    }

    return (
        <section className="card">
            <h3>Recurring</h3>

            {rules.length === 0 && (
                <p className="muted small" style={{ margin: 0 }}>
                    Rent, subscriptions, salary: add them once and they appear
                    every month.
                </p>
            )}

            <div style={{ display: "grid", gap: 6 }}>
                {rules.map((r) => {
                    const income = r.kind === "income";
                    return (
                        <div
                            key={r.id}
                            style={{
                                display: "flex",
                                gap: 6,
                                alignItems: "center",
                                padding: "6px 8px",
                                borderRadius: 10,
                                border: `1px solid ${editingId === r.id ? "var(--accent)" : "transparent"}`,
                            }}
                        >
                            <span style={{ flex: 1, minWidth: 0 }}>
                                <b
                                    style={{
                                        color: income ? "var(--text)" : undefined,
                                    }}
                                >
                                    {income ? "+" : ""}
                                    {fmt(r.amount)}
                                </b>{" "}
                                {r.note || (income ? "Income" : "No note")}
                                <span className="muted small">
                                    {" "}
                                    ·{" "}
                                    {income
                                        ? "Income"
                                        : catName(r.category_id)}{" "}
                                    · day {r.day_of_month}
                                    {wallets.length > 0 && " · " + (wallets.find(w => w.id === r.wallet_id)?.name ?? "Main")}
                                </span>
                            </span>
                            <button onClick={() => startEdit(r)}>Edit</button>
                            <button
                                className="danger"
                                onClick={() => remove(r)}
                            >
                                ✕
                            </button>
                        </div>
                    );
                })}
            </div>

            <div
                ref={formRef}
                style={{ display: "grid", gap: 8, paddingTop: 14 }}
            >
                <b>
                    {editingId ? "Edit recurring item" : "Add recurring item"}
                </b>

                <div className="chips">
                    <button
                        type="button"
                        className={`chip ${kind === "expense" ? "on" : ""}`}
                        disabled={!!editingId}
                        onClick={() => setKind("expense")}
                    >
                        Expense
                    </button>
                    <button
                        type="button"
                        className={`chip ${kind === "income" ? "on" : ""}`}
                        disabled={!!editingId}
                        onClick={() => setKind("income")}
                    >
                        Income
                    </button>
                </div>

                <input
                    inputMode="decimal"
                    placeholder="Amount"
                    value={amount}
                    onChange={(e) => {
                        setAmount(e.target.value);
                        setError("");
                    }}
                />
                <input
                    placeholder={
                        kind === "income"
                            ? "Source (e.g. Salary)"
                            : "Note (e.g. Rent)"
                    }
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                />
                {wallets.length > 0 && <WalletSelect wallets={wallets} value={wallet} onChange={setWallet} />}
                {kind === "expense" && (
                    <select
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                    >
                        <option value="">Uncategorized</option>
                        {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name}
                            </option>
                        ))}
                    </select>
                )}
                <label
                    style={{ display: "flex", gap: 8, alignItems: "center" }}
                >
                    Day of month
                    <input
                        type="number"
                        min={1}
                        max={31}
                        value={day}
                        style={{ width: 70 }}
                        onChange={(e) => setDay(e.target.value)}
                    />
                </label>
                <label
                    style={{ display: "flex", gap: 8, alignItems: "center" }}
                >
                    Starts on
                    <input
                        type="date"
                        value={startsOn}
                        onChange={(e) => setStartsOn(e.target.value)}
                    />
                </label>

                {error && (
                    <p className="error" style={{ margin: 0 }}>
                        {error}
                    </p>
                )}

                <div style={{ display: "flex", gap: 8 }}>
                    <button
                        className="primary"
                        style={{ flex: 1 }}
                        disabled={saving}
                        onClick={() => submit(save)}
                    >
                        {editingId ? "Save changes" : "Add"}
                    </button>
                    {editingId && <button onClick={reset}>Cancel</button>}
                </div>

                <small>
                    {editingId
                        ? "Changes apply to entries created from now on. Entries already created keep their old values."
                        : "Entries appear automatically after the next sync. A day like 31 becomes the last day of shorter months."}
                </small>
            </div>
        </section>
    );
}
