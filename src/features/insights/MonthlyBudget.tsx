import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { readBudget, type BudgetMonth } from "../../database/budgets";
import { useDb } from "../../hooks/useDb";
import { useAmounts } from "../privacy/context";
import BudgetSheet from "./BudgetSheet";
import "./monthlyBudget.css";

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
type Props = { month: string; today: string; setMonth: (month: string) => void };
const width = (used: number, limit: number) => Math.min(100, 100 * used / limit) + "%";

export function BudgetShortcut({ today, open }: { today: string; open: () => void }) {
    const db = useDb();
    const { fmtCents } = useAmounts();
    const data = useLiveQuery(() => readBudget(db, today.slice(0, 7), today), [db, today]);
    const row = data?.[0];
    if (!row?.plan) return null;
    return (
        <button className="budget-shortcut" onClick={open}>
            <span>Daily allowance <b>{fmtCents(row.allowance!)}</b></span>
            <span className="budget-track"><span style={{ width: width(row.spent, row.limit) }} /></span>
            <span>{fmtCents(Math.abs(row.remaining))} {row.remaining < 0 ? "over" : "left"} ↗</span>
        </button>
    );
}

function Overview({ row, today, edit }: { row: BudgetMonth; today: string; edit: () => void }) {
    const { fmtCents: money } = useAmounts();
    const { plan, month, spent, remaining, allowance, daysLeft, limit, projection, upcoming } = row;
    const current = today.slice(0, 7);
    const future = month > current;
    const closed = month < current;
    if (!plan) return (
        <section className="budget-cover">
            <h2>Monthly budget</h2>
            <p>Set one limit across all wallets and categories. See what’s left per day after upcoming expenses.</p>
            <button onClick={edit}>Set monthly budget</button>
        </section>
    );
    const delta = projection - limit;
    return (
        <section className="budget-cover" aria-label="Monthly budget">
            <div className="between">
                <span>{closed ? remaining < 0 ? "Over budget" : "Unused budget" : future ? "Planned daily allowance" : "Daily allowance"}</span>
                <button onClick={edit}>Edit budget</button>
            </div>
            <h2>{money(allowance ?? Math.abs(remaining))}</h2>
            {!closed && <small>{daysLeft} {daysLeft === 1 ? "day" : "days"} left{!future && ", including today"} · {money(upcoming)} set aside</small>}
            <div className="budget-scale" aria-hidden="true">
                <i style={{ width: width(spent, limit) }} />
                <i style={{ width: width(upcoming, limit) }} />
            </div>
            <div className="between budget-used">
                <span>{money(spent)} spent</span>
                <span>{money(Math.abs(remaining))} {remaining < 0 ? "over" : "left"}</span>
            </div>
            <div className="budget-reckoning">
                <div><small>Monthly limit</small><b>{money(limit)}</b></div>
                <div><small>Rollover</small><b>{future && plan.rollover ? "Pending" : money(row.carry)}</b></div>
                <div><small>{closed ? "Final spending" : future ? "Planned costs" : "Forecast"}</small>
                    <b>{money(projection)}</b></div>
            </div>
            {plan.rollover && <small>Base {money(plan.limit_cents)} · {future ? "Rollover is added when the month starts." : "Rollover included in the limit."}</small>}
            {!closed && <>
                <p>{delta > 0 ? money(delta) + " over the limit" : delta === 0 ? "At the limit" : money(-delta) + " under the limit"}
                    {future ? " in planned costs." : " at this pace."}</p>
                <details>
                    <summary>How this works</summary>
                    <div className="budget-math">
                        <div className="between"><span>Future entries</span><b>{money(row.booked)}</b></div>
                        <div className="between"><span>Recurring expenses</span><b>{money(row.recurring)}</b></div>
                        <div className="between"><span>Subscription renewals</span><b>{money(row.renewals)}</b></div>
                        <div className="between"><span>After upcoming costs</span><b>{money(row.available)}</b></div>
                    </div>
                    <p>We divide what’s left after these costs by {daysLeft} {daysLeft === 1 ? "day" : "days"} and round down to the nearest cent.</p>
                    {row.renewals > 0 && <p>A subscription logged manually can also appear as an upcoming renewal.</p>}
                    <p>The forecast uses your spending pace or total known costs, whichever is higher. Check Forecast for available cash and debt payments.</p>
                </details>
            </>}
        </section>
    );
}

function Challenges({ row, today }: { row: BudgetMonth; today: string }) {
    const { fmtCents: money } = useAmounts();
    const { goal, daily, noSpend, days, plan, target, spent, projection } = row;
    const closed = row.month < today.slice(0, 7);
    const [selected, select] = useState<number>();
    const first = new Date(row.month + "-01T00:00:00").getDay();
    const day = selected ?? daily.length;
    return (
        <section className="card budget-days" aria-label="Spending challenges">
            <div className="between">
                <h2>No-spend days</h2>
                <b>{noSpend} {goal ? "of " + goal : closed ? "total" : "so far"}</b>
            </div>
            <div className="budget-dates">
                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(d => <small key={d}>{d}</small>)}
                {Array.from({ length: days }, (_, i) => (
                    <button key={i} style={i === 0 ? { gridColumnStart: first + 1 } : undefined} disabled={i >= daily.length} aria-pressed={i + 1 === day}
                        aria-label={`Day ${i + 1}, ${i >= daily.length ? "upcoming" : daily[i] ? "spent " + money(daily[i]) : "no spending"}`}
                        className={daily[i] === 0 ? "free" : ""} onClick={() => select(i + 1)}>{i + 1}</button>
                ))}
            </div>
            <small>{day ? `Day ${day} · ` + (daily[day - 1] ? money(daily[day - 1]) + " spent" : "No spending recorded") : "The month hasn’t started yet."}</small>
            {!!goal && <p>{noSpend >= goal ? "Goal reached" : closed ? `${goal - noSpend} days short of your goal` :
                `${goal - noSpend} more no-spend days to reach your goal`}</p>}
            {!!plan?.reduce_percent && <div className="budget-cut">
                <b>Spend {plan.reduce_percent}% less than last month</b>
                {target === null ? <p>Needs a completed month with recorded spending.</p> : <>
                    <p>{money(spent)} spent · Target {money(target)}</p>
                    <small>{spent > target ? money(spent - target) + " over target" : closed ? "Challenge met" :
                        projection > target ? "Above target at this pace" : "On track"} · Last month {money(row.prior)}</small>
                </>}
            </div>}
        </section>
    );
}

export default function MonthlyBudget({ month, today, setMonth }: Props) {
    const db = useDb();
    const { fmtCents: money } = useAmounts();
    const [editing, setEditing] = useState(false);
    const rows = useLiveQuery(() => readBudget(db, month, today, true), [db, month, today]);
    const pending = useLiveQuery(async () => (await db.meta.get("budget-sync"))?.value === "unavailable", [db]);
    if (!rows) return <p role="status">Loading budget…</p>;
    const row = rows[0];
    return (
        <div className="monthly-budget">
            <Overview row={row} today={today} edit={() => setEditing(true)} />
            {pending && row.plan && <p className="muted small">Budget settings stay on this device until the Supabase budget migration runs.</p>}
            <Challenges row={row} today={today} />
            <section className="card budget-history" aria-label="Budget history">
                <h2>Budget history</h2>
                <small>Spending against each month’s limit</small>
                {rows.map(r => <button key={r.month} disabled={month === r.month} onClick={() => { setMonth(r.month); window.scrollTo(0, 0); }}>
                    <span>{monthFormat.format(new Date(r.month + "-01T00:00:00"))}</span>
                    <span className="budget-track">{r.limit > 0 && <span style={{ width: width(r.spent, r.limit) }} />}</span>
                    <span>{money(r.spent)}<small>{r.limit ? " / " + money(r.limit) : " · No limit"}</small></span>
                </button>)}
            </section>
            {editing && <BudgetSheet row={row} close={() => setEditing(false)} />}
        </div>
    );
}
