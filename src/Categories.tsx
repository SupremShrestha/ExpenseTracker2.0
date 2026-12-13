import { useDb } from "./useDb";
import { parseAmount } from "./validation";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { addCategory, updateCategory, deleteCategory } from "./db";

export default function Categories() {
    const db = useDb();
    const [name, setName] = useState("");
    const [color, setColor] = useState("#444444");

    const categories =
        useLiveQuery(
            () => db.categories.filter((c) => !c.deleted_at).sortBy("name"),
            [],
        ) ?? [];

    async function add() {
        if (!name.trim()) return;
        await addCategory(db, name, color);
        setName("");
    }

    async function remove(id: string, label: string) {
        if (
            window.confirm(
                `Delete "${label}"? Its expenses will become Uncategorized.`,
            )
        )
            await deleteCategory(db, id);
    }

    return (
        <details style={{ margin: "16px 0" }}>
            <summary>
                <b>Manage categories &amp; budgets</b>
            </summary>

            <div className="category-editor">
                {categories.map((c) => (
                    <div
                        key={c.id}
                        style={{
                            display: "flex",
                            gap: 6,
                            alignItems: "center",
                        }}
                    >
                        <input
                            type="color"
                            aria-label={`Color for ${c.name}`}
                            defaultValue={c.color ?? "#444444"}
                            onChange={(e) =>
                                updateCategory(db, c.id, { color: e.target.value })
                            }
                        />
                        <input
                            key={`n-${c.id}-${c.updated_at}`}
                            aria-label="Category name"
                            defaultValue={c.name}
                            style={{ flex: 1, minWidth: 0 }}
                            onBlur={(e) => {
                                const v = e.target.value.trim();
                                if (!v) e.target.value = c.name;
                                else if (v !== c.name)
                                    updateCategory(db, c.id, { name: v });
                            }}
                        />
                        <input
                            key={`b-${c.id}-${c.updated_at}`}
                            inputMode="decimal"
                            aria-label={`Monthly budget for ${c.name}`}
                            placeholder="Budget"
                            defaultValue={c.budget ?? ""}
                            style={{ width: 88 }}
                            onBlur={(e) => {
                                const raw = e.target.value.trim();
                                const v = raw === "" ? null : parseAmount(raw);
                                if (
                                    v !== null &&
                                    (!Number.isFinite(v) || v < 0)
                                ) {
                                    e.target.value = String(c.budget ?? "");
                                    return;
                                }
                                if (v !== (c.budget ?? null))
                                    updateCategory(db, c.id, { budget: v });
                            }}
                        />
                        <button className="danger ghost" aria-label={`Delete ${c.name}`} onClick={() => remove(c.id, c.name)}>✕</button>
                    </div>
                ))}

                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input
                        type="color"
                        aria-label="New category color"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                    />
                    <input
                        placeholder="New category"
                        value={name}
                        style={{ flex: 1, minWidth: 0 }}
                        onChange={(e) => setName(e.target.value)}
                    />
                    <button onClick={add}>Add</button>
                </div>
            </div>
        </details>
    );
}
