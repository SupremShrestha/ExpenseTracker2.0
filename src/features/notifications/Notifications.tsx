import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import Sheet from "../../components/ui/Sheet";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import { claimNotifications, markRead, unreadAlerts } from "./alerts";

function useDeviceAlerts() {
    const db = useDb();
    return useLiveQuery(async () => (await db.meta.get("device-alerts"))?.value === "on", [db]);
}

function permission() {
    return "Notification" in window ? Notification.permission : "unsupported";
}

async function notify() {
    // Keep names, balances and amounts off the lock screen.
    const options = { body: "Open Khata to review your alerts.", icon: "/pwa-192x192.png", tag: "khata-alerts" };
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) await registration.showNotification("Khata", options);
    else new Notification("Khata", options);
}

export function NotificationSettings() {
    const db = useDb();
    const enabled = useDeviceAlerts();
    const [state, setState] = useState(permission);
    const [error, setError] = useState("");
    const { submit, saving } = useSave(setError);

    async function toggle() {
        setError("");
        if (!enabled) {
            const result = await Notification.requestPermission();
            setState(result);
            if (result !== "granted") return;
        }
        await db.meta.put({ key: "device-alerts", value: enabled ? "off" : "on" });
    }

    return (
        <section className="card">
            <h3>Notifications</h3>
            <p className="small muted">The bell shows monthly budgets at 80% and 100%, plus payments on debts, wishlist targets, subscriptions and recurring entries due within three days.</p>
            <label className="check-line">
                <input type="checkbox" checked={!!enabled} disabled={saving || enabled === undefined ||
                    (!enabled && (state === "unsupported" || state === "denied"))} onChange={() => submit(toggle)} />
                Device notifications
            </label>
            <small>{state === "unsupported" ? "This browser only supports in-app alerts." :
                state === "denied" ? "Notifications are blocked in your browser settings." :
                "Checked while Khata is open and when you return. Device alerts hide amounts and names."}</small>
            {error && <p role="alert" className="error">{error}</p>}
        </section>
    );
}

export default function Notifications({ date }: { date: string }) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const alerts = useLiveQuery(() => unreadAlerts(db, date), [db, date]);
    const enabled = useDeviceAlerts();
    const [open, setOpen] = useState(false);
    const [error, setError] = useState("");
    const { submit, saving } = useSave(setError);

    useEffect(() => {
        if (!enabled || !alerts?.length || permission() !== "granted") return;
        const timer = window.setTimeout(async () => {
            try {
                const keys = await claimNotifications(db, alerts);
                if (!keys.length) return;
                try {
                    await notify();
                } catch {
                    await db.meta.bulkDelete(keys);
                    setError("Device notification unavailable. You can still review alerts here.");
                }
            } catch {
                setError("Couldn’t check device alerts.");
            }
        }, 400);
        return () => clearTimeout(timer);
    }, [db, alerts, enabled]);

    const count = alerts?.length ?? 0;
    return (
        <>
            <button className="bell" disabled={alerts === undefined}
                aria-label={alerts === undefined ? "Loading notifications" : "Notifications, " + count + " unread"}
                onClick={() => setOpen(true)}>
                <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 9a6 6 0 0 0-12 0c0 7-3 6-3 8h18c0-2-3-1-3-8M10 20a2.5 2.5 0 0 0 4 0" />
                </svg>
                {count > 0 && <span>{count > 9 ? "9+" : count}</span>}
            </button>
            {open && (
                <Sheet title="Notifications" saving={saving} error={error} onClose={() => setOpen(false)}
                    saveLabel={count ? "Mark all as read" : "Done"} onSave={() => submit(async () => {
                        if (alerts?.length) await markRead(db, alerts);
                        setOpen(false);
                    })}>
                    {alerts?.map(alert => (
                        <div className="alert-line" key={alert.id}>
                            <div>
                                <small>{alert.label}</small>
                                <b>{alert.title}</b>
                                <span>{fmtCents(alert.amount)}
                                    {alert.limit ? " of " + fmtCents(alert.limit) : null}
                                    {alert.due && (" · " + (alert.due === date ? "Today" : alert.due))}
                                </span>
                                {alert.due && <small>{alternateDate(alert.due)}</small>}
                            </div>
                            <button type="button" aria-label={"Dismiss " + alert.title} disabled={saving}
                                onClick={() => submit(async () => { await markRead(db, [alert]); })}>✓</button>
                        </div>
                    ))}
                    {count === 0 && <p className="center muted">No unread alerts.</p>}
                    <small>Budget milestones, wishlist targets and payments due in the next three days appear here.</small>
                </Sheet>
            )}
        </>
    );
}
