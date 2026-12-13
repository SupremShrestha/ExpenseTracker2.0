import { useState } from "react";
import { useCategories, useFrequentCategories } from "../../hooks/useData";
import { useDb } from "../../hooks/useDb";
import { addCategory } from "../../database/writes";

const PALETTE = ["#222222", "#555555", "#888888", "#aaaaaa", "#737373", "#444444"];

type Props = {
    categoryId: string;
    setCategoryId: (value: string) => void;
    saving: boolean;
    submit: (action: () => Promise<void>) => void;
};

export default function CategoryPicker({ categoryId, setCategoryId, saving, submit }: Props) {
    const db = useDb();
    const [adding, setAdding] = useState(false);
    const [newName, setNewName] = useState("");

    const categories = useCategories();
    const topIds = useFrequentCategories();

    const byId = new Map(categories.map((c) => [c.id, c]));
    const ordered = [
        ...topIds.filter((id) => byId.has(id)),
        ...categories.map((c) => c.id).filter((id) => !topIds.includes(id)),
    ];
    const chipIds = ordered.slice(0, 6);
    if (categoryId && byId.has(categoryId) && !chipIds.includes(categoryId))
        chipIds.push(categoryId);
    const extraIds = ordered.slice(6).filter((id) => !chipIds.includes(id));

    async function createCategory() {
        const name = newName.trim();
        if (!name) return;
        const existing = categories.find(
            (c) => c.name.toLowerCase() === name.toLowerCase(),
        );
        if (existing) {
            setCategoryId(existing.id);
        } else {
            const id = await addCategory(
                db,
                name,
                PALETTE[categories.length % PALETTE.length],
            );
            setCategoryId(id);
        }
        setNewName("");
        setAdding(false);
    }

    return (
        <>
            <div className="eyebrow picker-label">Category</div>
            <div className="chips">
                {chipIds.map((id) => {
                    const c = byId.get(id);
                    if (!c) return null;
                    return (
                        <button
                            type="button"
                            key={id}
                            aria-pressed={categoryId === id}
                            className={`chip ${categoryId === id ? "on" : ""}`}
                            onClick={() =>
                                setCategoryId(categoryId === id ? "" : id)
                            }
                        >
                            <i
                                className="swatch"
                                style={{ background: c.color ?? "#9ca3af" }}
                            />
                            {c.name}
                        </button>
                    );
                })}
                <button
                    type="button"
                    className="chip"
                    onClick={() => setAdding(!adding)}
                >
                    + New
                </button>
            </div>

            {categories.length === 0 && !adding && (
                <p className="muted small picker-hint" style={{ margin: 0 }}>
                    No categories yet. Tap “+ New” to create your first one.
                </p>
            )}

            {adding && (
                <div style={{ display: "flex", gap: 6 }}>
                    <input
                        autoFocus
                        placeholder="New category name"
                        value={newName}
                        style={{ flex: 1 }}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault(); // don't submit the expense form
                                submit(createCategory);
                            }
                        }}
                    />
                    <button
                        type="button"
                        className="primary"
                        disabled={saving}
                        onClick={() => submit(createCategory)}
                    >
                        Create
                    </button>
                </div>
            )}

            {extraIds.length > 0 && (
                <select
                    value=""
                    onChange={(e) => {
                        if (e.target.value) setCategoryId(e.target.value);
                    }}
                >
                    <option value="">More categories…</option>
                    {extraIds.map((id) => (
                        <option key={id} value={id}>
                            {byId.get(id)?.name}
                        </option>
                    ))}
                </select>
            )}
        </>
    );
}
