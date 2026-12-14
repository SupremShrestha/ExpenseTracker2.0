import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../../hooks/useDb";
import { readWishlist } from "../../database/wishlist";
import { toCents } from "../../domain/money";
import { useGoals } from "../../hooks/useData";
import { useAmounts } from "../privacy/context";
import { useState } from "react";
import { today } from "../../utils/dates.ts";
import type { Goal } from "../../database/schema";
import GoalSheet from "./GoalSheet";

function monthsLeft(deadline: string): number | null {
    const [ty, tm, td] = today().split("-").map(Number);
    const [y, m, d] = deadline.split("-").map(Number);
    const days =
        (new Date(y, m - 1, d).getTime() - new Date(ty, tm - 1, td).getTime()) /
        86_400_000;
    if (days <= 0) return null; // deadline passed
    return Math.max(1, Math.ceil(days / 30.44));
}

export default function Goals({ openWishlist }: { openWishlist: () => void }) {
    const { fmtCents } = useAmounts();
    const [sheet, setSheet] = useState<{
        goal: Goal | null;
        mode: "edit" | "money";
    } | null>(null);

    const goals = useGoals();
    const db = useDb();
    const wishes = useLiveQuery(async () => (await readWishlist(db)).filter(w => !w.payment), [db]) ?? [];
    const reserved = wishes.reduce((sum, w) => sum + w.item.saved_cents, 0);
    const savedInGoals = goals.reduce((sum, goal) => sum + toCents(goal.saved), 0);

    return (
        <section className="card">
            <div
                style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                }}
            >
                <h3 style={{ margin: 0 }}>Savings goals</h3>
                <button onClick={() => setSheet({ goal: null, mode: "edit" })}>
                    + Goal
                </button>
            </div>

            {wishes.length > 0 && (
                <div className="purchase-math goal-summary">
                    <div><span>Saved in goals</span><b>{fmtCents(savedInGoals)}</b></div>
                    <div><button className="link" onClick={openWishlist}>Wishlist savings ↗</button><b>{fmtCents(reserved)}</b></div>
                    <div><span>Total set aside</span><b>{fmtCents(savedInGoals + reserved)}</b></div>
                </div>
            )}
            {goals.length === 0 && (
                <p className="muted small" style={{ margin: "8px 0 0" }}>
                    Saving for something? Add a goal with a target to track your
                    progress.
                </p>
            )}

            <div
                style={{
                    display: "grid",
                    gap: 16,
                    marginTop: goals.length ? 12 : 0,
                }}
            >
                {goals.map((g) => {
                    const saved = toCents(g.saved);
                    const target = toCents(g.target);
                    const pct = Math.min(100, (saved / target) * 100);
                    const remaining = Math.max(0, target - saved);
                    const reached = saved >= target;
                    const left = g.deadline ? monthsLeft(g.deadline) : null;

                    let hint = "";
                    if (reached) hint = "Goal reached";
                    else if (g.deadline && left === null)
                        hint = `Deadline passed · ${fmtCents(remaining)} to go`;
                    else if (g.deadline && left !== null)
                        hint = `${fmtCents(remaining)} to go · about ${fmtCents(Math.round(remaining / left))} per month until ${g.deadline}`;
                    else hint = `${fmtCents(remaining)} to go`;

                    return (
                        <div key={g.id}>
                            <div
                                style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    gap: 8,
                                }}
                            >
                                <b
                                    style={{
                                        minWidth: 0,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                    }}
                                >
                                    {g.name}
                                </b>
                                <span
                                    className="muted small"
                                    style={{ whiteSpace: "nowrap" }}
                                >
                                    {fmtCents(saved)} / {fmtCents(target)} ·{" "}
                                    {pct.toFixed(0)}%
                                </span>
                            </div>
                            <div
                                style={{
                                    height: 8,
                                    borderRadius: 4,
                                    background: "rgba(128,128,128,0.25)",
                                    margin: "8px 0 6px",
                                }}
                            >
                                <div
                                    style={{
                                        width: `${pct}%`,
                                        height: "100%",
                                        borderRadius: 4,
                                        background: reached
                                            ? "var(--text)"
                                            : "var(--accent)",
                                    }}
                                />
                            </div>
                            <div className="muted small">{hint}</div>
                            <div
                                style={{
                                    display: "flex",
                                    gap: 8,
                                    marginTop: 8,
                                }}
                            >
                                <button
                                    onClick={() =>
                                        setSheet({ goal: g, mode: "money" })
                                    }
                                >
                                    Add / take out
                                </button>
                                <button
                                    className="ghost"
                                    onClick={() =>
                                        setSheet({ goal: g, mode: "edit" })
                                    }
                                >
                                    Edit
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            {sheet && (
                <GoalSheet
                    goal={sheet.goal}
                    mode={sheet.mode}
                    onClose={() => setSheet(null)}
                />
            )}
        </section>
    );
}
