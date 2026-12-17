import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { android, KhataAlerts } from "../../mobile/android";
import Sheet from "../../components/ui/Sheet";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import { claimNotifications, DEFAULT_TIME, markRead, REMINDER_TIME, unreadAlerts } from "./alerts";

function useDeviceAlerts() {
    const db = useDb();
    return useLiveQuery(async () => (await db.meta.get("device-alerts"))?.value === "on", [db]);
}

type Permission = NotificationPermission | "unsupported";

// Returning from system settings can change access without a page reload.
function onReturn(refresh: () => void) {
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
        window.removeEventListener("focus", refresh);
        document.removeEventListener("visibilitychange", refresh);
    };
}

async function permission(request = false): Promise<Permission> {
    if (android) return (await (request ? KhataAlerts.request() : KhataAlerts.status())).permission;
    if (typeof window.Notification?.requestPermission !== "function") return "unsupported";
    return request ? Notification.requestPermission() : Notification.permission;
}

async function notify(test = false) {
    if (android) return KhataAlerts.show({ test });
    // Keep names, balances and amounts off the lock screen.
    const options = {
        body: test ? "Device notifications are on." : "Open Khata to review your alerts.",
        icon: "/pwa-192x192.png", tag: test ? "khata-test" : "khata-alerts",
    };
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) await registration.showNotification("Khata", options);
    else new Notification("Khata", options);
}

export function NotificationSettings() {
    const db = useDb();
    const enabled = useDeviceAlerts();
    const time = useLiveQuery(async () => (await db.meta.get(REMINDER_TIME))?.value ?? DEFAULT_TIME, [db]);
    const [state, setState] = useState<Permission>();
    const [error, setError] = useState("");
    const [tested, setTested] = useState(false);
    const { submit, saving } = useSave(setError);
    const active = !!enabled && state === "granted";

    useEffect(() => {
        let disposed = false;
        function refresh() {
            if (document.hidden) return;
            permission().then(result => {
                if (!disposed) setState(result);
            }).catch(() => {
                if (!disposed) setError("Couldn’t check notification permission. Try reopening Khata.");
            });
        }
        refresh();
        const unsubscribe = onReturn(refresh);
        return () => {
            disposed = true;
            unsubscribe();
        };
    }, []);

    async function toggle() {
        setError("");
        setTested(false);
        if (!active && state !== "granted") {
            const result = await permission(true).catch(() => {
                setError("Couldn’t request permission. Check notification settings on this device.");
            });
            if (!result) return;
            setState(result);
            if (result === "default") setError("Permission wasn’t granted. Tap Device notifications to try again.");
            if (result !== "granted") return;
        }
        await db.meta.put({ key: "device-alerts", value: active ? "off" : "on" });
    }

    async function testAlert() {
        setError("");
        setTested(false);
        try {
            await notify(true);
            setTested(true);
        } catch {
            setError("Couldn’t send a test notification. Check notification permissions on this device.");
            setState(await permission());
        }
    }

    return (
        <section className="card">
            <h3>Notifications</h3>
            <p className="small muted">The bell shows monthly budgets at 80% and 100%, plus payments on debts, wishlist targets, subscriptions and recurring entries due within three days.</p>
            <label className="check-line">
                <input type="checkbox" checked={active} disabled={saving || enabled === undefined ||
                    !state || state === "unsupported" || state === "denied"} onChange={() => submit(toggle)} />
                Device notifications
            </label>
            <small>{state === "unsupported" ? "This browser only supports in-app alerts." :
                state === "denied" ? (android ? "Allow notifications for Khata in Android settings." :
                    "Allow notifications for Khata in your browser’s site settings.") :
                android ? "Get reminders while Khata is closed. Names and amounts stay private." :
                "Checked while Khata is open and when you return. Device alerts hide amounts and names."}</small>
            {android && active && <>
                <label className="between reminder-time">Reminder time
                    <input type="time" value={time ?? DEFAULT_TIME} disabled={!time || saving}
                        onChange={event => {
                            const value = event.currentTarget.value;
                            if (value) void submit(async () => {
                                setError("");
                                await db.meta.put({ key: REMINDER_TIME, value });
                            });
                        }} />
                </label>
                <small>Three days before and on the due date, around this local time. Dismiss an item in the bell to skip its reminders. Budget alerts update when you use Khata.</small>
            </>}
            {android && state === "denied" && <div className="notification-actions">
                <button disabled={saving} onClick={() => submit(async () => {
                    setError("");
                    try { await KhataAlerts.openSettings(); }
                    catch { setError("Open Settings → Apps → Khata → Notifications."); }
                })}>Open notification settings</button>
            </div>}
            {active && <div className="notification-actions">
                <button disabled={saving} onClick={() => submit(testAlert)}>Send test notification</button>
                {tested && <small role="status">Test sent</small>}
            </div>}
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
        if (!enabled || !alerts?.length) return;
        // Android's alarm receiver handles due items, even while Khata is open.
        const immediate = android ? alerts.filter(a => !a.due) : alerts;
        if (!immediate.length) return;
        let timer: number;
        let disposed = false;
        const deliver = async () => {
            try {
                if (await permission() !== "granted" || disposed || document.hidden) return;
                const keys = await claimNotifications(db, immediate);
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
        };
        function schedule() {
            clearTimeout(timer);
            if (!document.hidden) timer = window.setTimeout(deliver, 400);
        }
        schedule();
        const unsubscribe = onReturn(schedule);
        return () => {
            disposed = true;
            clearTimeout(timer);
            unsubscribe();
        };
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
