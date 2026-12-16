import { useCallback, useLayoutEffect, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../../hooks/useDb";
import { HIDE_KEY, lockAll, readLock } from "./lock";
import { Privacy } from "./context";
import Unlock from "./Unlock";
import "./privacy.css";

export default function PrivacyGate({ children, signOut }: { children: ReactNode; signOut: () => void }) {
    const db = useDb();
    const [unlocked, setUnlocked] = useState<string | null>(null);
    const [lockingId, setLockingId] = useState<string>();
    const [error, setError] = useState("");
    const settings = useLiveQuery(async () => {
        try {
            const [lock, hidden] = await Promise.all([readLock(db), db.meta.get(HIDE_KEY)]);
            return { lock, hidden: hidden?.value === "on" };
        } catch { return null; }
    }, [db]);
    const lock = settings?.lock ?? null;
    const active = !!lock && unlocked === lock.id;
    const minutes = lock?.minutes;
    const lockNow = useCallback(() => {
        // Hide the ledger immediately. Wait for the new lock ID before
        // accepting input so the database update cannot reset a typed PIN.
        setUnlocked(null);
        setLockingId(lock?.id);
        lockAll(db).catch(() => {
            setLockingId(undefined);
            setError("This tab locked. Check other tabs separately.");
        });
    }, [db, lock?.id]);

    // Cover the page immediately in the background. A short camera/file-picker
    // visit can return to a draft, while an idle session loses access to Shell.
    useLayoutEffect(() => {
        if (!active || !minutes) return;
        let timer = 0;
        const delay = minutes * 60_000;
        let until = Date.now() + delay;
        const cover = (show: boolean) => document.documentElement.toggleAttribute("data-khata-covered", show);
        function check() {
            clearTimeout(timer);
            const left = until - Date.now();
            if (left <= 0) {
                cover(true);
                setUnlocked(null);
            } else {
                cover(document.hidden);
                timer = window.setTimeout(check, left);
            }
        }
        function activity() {
            if (!document.hidden && Date.now() < until) until = Date.now() + delay;
            check();
        }
        function leave() {
            cover(true);
            setUnlocked(null);
        }
        const events = ["pointerdown", "keydown", "wheel", "touchmove"];
        for (const name of events) document.addEventListener(name, activity, { passive: true, capture: true });
        document.addEventListener("visibilitychange", check);
        window.addEventListener("pagehide", leave);
        window.addEventListener("pageshow", check);
        check();
        return () => {
            clearTimeout(timer);
            cover(false);
            for (const name of events) document.removeEventListener(name, activity, true);
            document.removeEventListener("visibilitychange", check);
            window.removeEventListener("pagehide", leave);
            window.removeEventListener("pageshow", check);
        };
    }, [active, minutes]);

    if (settings === undefined) return <p className="muted center">Opening Khata…</p>;
    if (lock && lock.id === lockingId) return <p className="muted center" role="status">Locking Khata…</p>;
    if (!settings) return <p role="alert" className="center">Couldn’t read privacy settings. <button onClick={() => location.reload()}>Retry</button></p>;
    function toggle() {
        setError("");
        db.meta.put({ key: HIDE_KEY, value: settings?.hidden ? "off" : "on" })
            .catch(() => setError("Couldn’t save privacy mode."));
    }
    return (
        <>
            {error && <p role="alert" className="error center">{error}</p>}
            {lock && !active
                ? <Unlock key={lock.id} lock={lock} unlock={() => setUnlocked(lock.id)} signOut={signOut} />
                : <Privacy.Provider value={{ lock, hidden: settings.hidden, toggle, lockNow }}>{children}</Privacy.Provider>}
        </>
    );
}
