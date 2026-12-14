import { useEffect, useRef, useState } from "react";
import { useDb } from "../../hooks/useDb";
import { asciiDigits } from "../../domain/money";
import { deviceAvailable, enrollDevice } from "./device";
import { configure, intervals, makeLock, recoveryCode } from "./lock";
import { usePrivacy } from "./context";

function Pin({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
    return <label>{label}
        <input type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="new-password"
            value={value} onChange={e => change(asciiDigits(e.target.value).replace(/\D/g, ""))} />
    </label>;
}

type Mode = "setup" | "change" | "device" | "disable" | "timer";
const titles = {
    setup: "Enable app lock", change: "Change PIN", device: "Device unlock",
    disable: "Disable app lock", timer: "Change auto-lock",
};

export default function PrivacySettings() {
    const db = useDb();
    const { lock, hidden, toggle, lockNow } = usePrivacy();
    const [mode, setMode] = useState<Mode>();
    const [available, setAvailable] = useState(false);
    const [current, setCurrent] = useState("");
    const [pin, setPin] = useState("");
    const [repeat, setRepeat] = useState("");
    const [minutes, setMinutes] = useState(5);
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const request = useRef<AbortController | null>(null);
    useEffect(() => {
        deviceAvailable().then(setAvailable);
        return () => request.current?.abort();
    }, []);

    function edit(action?: Mode) {
        setCurrent(""); setPin(""); setRepeat(""); setError(""); setCode("");
        setMinutes(lock?.minutes ?? 5);
        setMode(action);
    }

    const settingPin = mode === "setup" || mode === "change";
    const deviceAction = lock?.device ? "Remove device unlock" : "Enable device unlock";
    async function save() {
        if (busy || !mode) return;
        setError("");
        if (settingPin && !code) {
            if (pin !== repeat) return setError("The PINs don’t match.");
            setCode(recoveryCode());
            return;
        }
        setBusy(true);
        const controller = new AbortController();
        request.current = controller;
        try {
            await configure(db, lock, current, mode === "disable" ? null : async () => {
                controller.signal.throwIfAborted();
                if (settingPin) return { ...await makeLock(pin, code, minutes), device: lock?.device };
                if (!lock) throw new Error("Set up a PIN first.");
                if (mode === "timer") return { ...lock, minutes };
                const device = lock.device ? undefined : await enrollDevice(controller.signal);
                return { ...lock, device };
            });
            edit();
        } catch (err) {
            setError(err instanceof Error && err.message.startsWith("Incorrect PIN") ? err.message
                : mode === "device" ? "Device verification was cancelled or unavailable. PIN access is unchanged."
                : "Couldn’t save app lock. Try again.");
            setCurrent("");
        } finally {
            setBusy(false);
            request.current = null;
        }
    }

    return (
        <section className="card privacy-settings" aria-label="Privacy and app lock">
            <h3>Privacy &amp; app lock</h3>
            <label className="check-line"><input type="checkbox" checked={hidden} onChange={toggle} /> Hide amounts</label>
            <p className="muted small">Masks money on summaries, lists and alerts. Editors, receipts and downloads can still show amounts.</p>
            <div className="between lock-heading">
                <b>App lock · {lock ? "On" : "Off"}</b>
                {lock && <button onClick={lockNow}>Lock now</button>}
            </div>
            <p className="muted small">{lock ? `Locks on reload or after ${lock.minutes} minute${lock.minutes === 1 ? "" : "s"} of inactivity. Unsaved drafts close when locked.`
                : "Protect this account with a six-digit PIN in this browser, even offline. This screen lock leaves stored data unencrypted."}</p>
            {!mode ? (
                <div className="lock-actions">
                    {!lock ? <button className="primary" disabled={!window.isSecureContext} onClick={() => edit("setup")}>Set up app lock</button> :
                        <>
                            <button onClick={() => edit("change")}>Change PIN</button>
                            <button onClick={() => edit("timer")}>Change auto-lock</button>
                            {(available || lock.device) && <button onClick={() => edit("device")}>{deviceAction}</button>}
                            <button onClick={() => edit("disable")}>Disable app lock</button>
                        </>}
                </div>
            ) : (
                <form className="lock-form" onSubmit={e => { e.preventDefault(); void save(); }}>
                    {mode === "device" && <small>Use your device’s fingerprint, face or screen lock when available. Your Khata PIN still works. Removing this option leaves any saved passkey in your device settings.</small>}
                    {mode === "disable" && <small>Removing the PIN also disables device unlock in this browser.</small>}
                    {settingPin && !code && <>
                        <Pin label="New PIN" value={pin} change={setPin} />
                        <Pin label="Confirm PIN" value={repeat} change={setRepeat} />
                    </>}
                    {(!code && mode === "setup" || mode === "timer") && <label>Auto-lock after
                        <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
                            {intervals.map(n => <option value={n} key={n}>{n} minute{n === 1 ? "" : "s"}</option>)}
                        </select>
                    </label>}
                    {code && <>
                        <b>Save your recovery code</b>
                        <output className="recovery-code">{code}</output>
                        <small>Keep this somewhere private. It can remove this lock if you forget your PIN. You’ll only see it once.{lock && " Your previous code will expire."}</small>
                        <label className="check-line"><input type="checkbox" required /> I saved my recovery code</label>
                    </>}
                    {lock && (!settingPin || code) && <Pin label="Current PIN" value={current} change={setCurrent} />}
                    {error && <p className="error" role="alert">{error}</p>}
                    <div className="lock-actions">
                        <button type="button" disabled={busy} onClick={() => edit()}>Cancel</button>
                        <button type="submit" className="primary" disabled={busy}>
                            {settingPin && !code ? "Continue" : mode === "device" ? deviceAction : titles[mode]}
                        </button>
                    </div>
                </form>
            )}
            {!window.isSecureContext && <small>Open Khata over HTTPS to set up app lock.</small>}
            {lock && !available && !lock.device && <small>Device unlock needs a supported browser and a screen lock.</small>}
        </section>
    );
}
