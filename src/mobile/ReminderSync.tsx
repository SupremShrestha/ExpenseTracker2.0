import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../hooks/useDb";
import { reminderPlan } from "../features/notifications/alerts";
import { today } from "../utils/dates";
import { KhataAlerts } from "./android";

// Keep scheduling independent of the PIN screen. Only an account change or
// an explicit opt-out should clear saved alarms, never WebView teardown.
export default function ReminderSync() {
    const db = useDb();
    const [date, setDate] = useState(today);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        function resume() {
            if (document.hidden) return;
            setDate(today());
            // OS permission or battery settings can change while Khata is away.
            setRetry(n => n + 1);
        }
        const timer = window.setInterval(() => setDate(today()), 60_000);
        document.addEventListener("visibilitychange", resume);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", resume);
        };
    }, []);

    const result = useLiveQuery(async () => {
        try { return { plan: await reminderPlan(db, date) }; }
        catch { return null; }
    }, [db, date, retry]);
    useEffect(() => {
        if (!result) return;
        const { plan } = result;
        let active = true;
        const update = plan ? KhataAlerts.schedule(plan) : KhataAlerts.cancelReminders();
        update.then(() => { if (active) setFailed(false); })
            .catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [result]);

    return failed || result === null ? <p role="alert" className="center error">
        Couldn’t update background reminders. <button onClick={() => setRetry(n => n + 1)}>Retry</button>
    </p> : null;
}
