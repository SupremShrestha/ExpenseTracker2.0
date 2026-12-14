import { useId, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../../hooks/useDb";
import { readCashFlow } from "../../database/cashFlow";
import { simulateSpending, type Horizon, type Projection } from "../../domain/cashFlow";
import { parseCents } from "../../domain/money";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import "./forecast.css";

const label = (date: string) => new Date(date + "T12:00:00").toLocaleDateString(undefined, {
    month: "short", day: "numeric",
});

function BalanceChart({ plan, daily }: { plan: Projection; daily: number }) {
    const { fmtCents, signedAmount } = useAmounts();
    const gradient = useId();
    const [index, setIndex] = useState<number | null>(null);
    const { points, closing, low, shortfall, belowSavings } = simulateSpending(plan, daily);
    const day = index ?? points.indexOf(low);
    const selected = points[day];
    const close = fmtCents(selected.balance) + " on " + label(selected.date);
    const series = [plan.total, ...points.map(p => p.balance)];
    const max = Math.max(...series);
    const min = Math.min(...series);
    const y = (n: number) => max === min ? 55 : 100 - (n - min) * 90 / (max - min);
    const line = (values: number[]) => values.map((v, i) =>
        i === 0 ? "M0 " + y(v) : `H${i * 400 / plan.days} V${y(v)}`).join(" ");
    const path = line(series);
    return (
        <div className="pace">
            <div className="pace-title">
                <div aria-live="polite">
                    <span>{daily ? "With daily spending" : "Projected balance"} · {label(plan.end)} {alternateDate(plan.end)}</span>
                    <h2>{fmtCents(closing)}</h2>
                </div>
                <strong>{signedAmount(closing - plan.total)} net</strong>
            </div>
            <div className="forecast-plot">
                <svg className="pace-chart" viewBox="0 0 400 110" preserveAspectRatio="none" aria-hidden="true">
                    <defs>
                        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0" stopColor="white" stopOpacity=".22" />
                            <stop offset="1" stopColor="white" stopOpacity=".01" />
                        </linearGradient>
                    </defs>
                    {[10, 55, 100].map(height => <path key={height} d={`M0 ${height}h400`} stroke="#ffffff20" />)}
                    <path d={path + " V110 H0 Z"} fill={`url(#${gradient})`} />
                    {min < 0 && max >= 0 && <path d={`M0 ${y(0)}h400`} stroke="#ccc" strokeDasharray="3 4" />}
                    <path d={path} fill="none" stroke="white" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="forecast-marker" style={{
                    left: (day + 1) * 100 / plan.days + "%", top: y(selected.balance) * 100 / 110 + "%",
                }} />
                <input type="range" min={0} max={plan.days - 1} value={day} aria-label="Inspect daily closing balance"
                    aria-valuetext={close} onChange={e => setIndex(e.target.valueAsNumber)}
                    style={{ left: 100 / plan.days + "%", width: 100 - 100 / plan.days + "%" }} />
            </div>
            <div className="between forecast-axis">
                <span>Now</span><span>{selected === low ? "Low" : "Close"} · {close}</span><span>{label(plan.end)}</span>
            </div>
            <div className="pace-metrics">
                <div>Now<b>{fmtCents(plan.total)}</b></div>
                <div>Money in<b>{fmtCents(plan.incoming)}</b></div>
                <div>Money out<b>{fmtCents(plan.commitments + daily * plan.days)}</b></div>
            </div>
            {shortfall ? <p>First negative closing balance on {label(shortfall)}.</p>
                : belowSavings && <p>Balance falls below your savings on {label(belowSavings)}.</p>}
        </div>
    );
}

function Scheduled({ plan }: { plan: Projection }) {
    const { fmtCents, signedAmount } = useAmounts();
    const names = new Map(plan.wallets.map(w => [w.id, w.name]));
    const name = (id: string | null) => names.get(id) ?? "Main";
    const dates = plan.timeline.filter(d => d.events.length);
    return (
        <>
            <section className="card" aria-label="Wallet projections">
                <h3>Wallet balances</h3>
                <div className="wallet-forecast muted small"><span>Scheduled only</span><span>Now</span><span>{label(plan.end)}</span></div>
                {plan.wallets.map(w => (
                    <div className="wallet-forecast" key={w.id ?? "main"}>
                        <span>{w.name}</span><span>{fmtCents(w.opening)}</span><b>{fmtCents(w.closing)}</b>
                        {w.low < 0 && <small className="danger">Low of {fmtCents(w.low)} on {label(w.lowDate)}</small>}
                    </div>
                ))}
            </section>
            <section className="card" aria-label="Scheduled cash flow">
                <h3>Scheduled cash flow</h3>
                {!dates.length && <p className="muted small">No upcoming payments or transfers. Add a future entry, recurring rule or subscription to see it here.</p>}
                {dates.map(day => (
                    <div key={day.date} className="forecast-day">
                        <div className="between">
                            <b>{day.date === plan.today ? "Today" : label(day.date)} {alternateDate(day.date)}</b>
                            <span>Close {fmtCents(day.balance)}</span>
                        </div>
                        {day.events.map((e, i) => e.kind === "transfer" ? (
                            <div className="report-line" key={i}>
                                <span>{name(e.walletId)} → {name(e.to)}<small>Transfer</small></span>
                                <b>{fmtCents(e.amountCents)}</b>
                            </div>
                        ) : (
                            <div className="report-line" key={i}>
                                <span>{e.title}<small>{e.source} · {name(e.walletId)}</small></span>
                                <b>{signedAmount(e.change)}</b>
                            </div>
                        ))}
                    </div>
                ))}
            </section>
        </>
    );
}

export default function Forecast({ today }: { today: string }) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const [days, setDays] = useState<Horizon>(30);
    const [input, setInput] = useState("");
    const plan = useLiveQuery(() => readCashFlow(db, today, days), [db, today, days]);
    const amount = input.trim() ? parseCents(input) : 0;
    const valid = Number.isFinite(amount);
    return (
        <section className="forecast" aria-label="Cash flow forecast">
            <div className="between forecast-period">
                <h2>Cash flow</h2>
                <div role="group" aria-label="Forecast period">
                    {([7, 30, 90] as const).map(n => (
                        <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>{n} days</button>
                    ))}
                </div>
            </div>
            {plan?.today === today && plan.days === days ? (
                <>
                    <BalanceChart key={days} plan={plan} daily={valid ? amount : 0} />
                    <section className="card allowance" aria-label="Daily spending estimate">
                        <div className="between"><b>Safe to spend per day</b><strong>{fmtCents(plan.daily)}</strong></div>
                        <p className="muted small">Based on cash now, after {fmtCents(plan.commitments)} in payments and {fmtCents(plan.reserved)} in savings. Excludes expected income.</p>
                        {plan.available < 0 && <p className="small danger">You need another {fmtCents(-plan.available)} to cover both without new income.</p>}
                        <label className="between">Try extra spending per day
                            <input inputMode="decimal" placeholder="0.00" value={input} aria-invalid={!valid}
                                onChange={e => setInput(e.target.value)} />
                        </label>
                        {!valid ? <p role="alert" className="error">Enter a valid amount of zero or more.</p>
                            : amount > 0 ? <div className="between small">
                                <span>{fmtCents(amount * days)} extra over {days} days · Chart only</span>
                                <button className="link" onClick={() => setInput("")}>Reset</button>
                            </div> : <small>Updates the chart only. Nothing is recorded.</small>}
                    </section>
                    <Scheduled plan={plan} />
                    <details>
                        <summary>How the forecast works</summary>
                        <p>Drag across the chart or use the arrow keys to inspect daily closing balances. Starting cash includes all wallets through today. Each day ends after recorded entries, recurring items, renewals and dated debt payments. Transfers only move cash between wallets.</p>
                        <p>Repayments use the original wallet or Main. Overdue amounts you owe count today. Overdue money owed to you and undated debts are excluded.</p>
                        <p>Saved amounts in goals and unpurchased wishes stay in your balance. The daily estimate protects those amounts and divides remaining cash after payments by {days} days, starting today.</p>
                        <p>Separate subscriptions and manual entries count separately. Check for duplicates. Everyday spending is excluded unless you enter it above.</p>
                    </details>
                </>
            ) : <p role="status">Loading forecast…</p>}
        </section>
    );
}
