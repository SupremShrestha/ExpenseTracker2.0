import { useEffect, useRef, useState } from "react";
import { Brand } from "../../components/brand/Brand";
import { useDb } from "../../hooks/useDb";
import { asciiDigits } from "../../domain/money";
import { verifyDevice } from "./device";
import { verify, type Lock } from "./lock";

export default function Unlock({ lock, unlock, signOut }: { lock: Lock; unlock: () => void; signOut: () => void }) {
    const db = useDb();
    const [recover, setRecover] = useState(false);
    const [input, setInput] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(Date.now);
    const pending = useRef<AbortController | null>(null);
    const waiting = !recover && lock.retryAt > now;
    useEffect(() => () => pending.current?.abort(), []);
    useEffect(() => {
        if (!waiting) return;
        const timer = window.setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(timer);
    }, [waiting]);

    async function submit(device = false) {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setError("");
        setBusy(true);
        try {
            const ok = device && lock.device ? await verifyDevice(lock.device, controller.signal)
                : await verify(db, lock, input, recover);
            if (controller.signal.aborted) return;
            if (ok && !recover) unlock();
            if (!ok) setError(recover ? "Check your recovery code." : device ? "Try again or use your PIN." : "Incorrect PIN.");
        } catch {
            setError(device ? "Device unlock unavailable or cancelled. Use your PIN." : "Couldn’t verify. Try again.");
        } finally {
            pending.current = null;
            setInput("");
            setNow(Date.now());
            setBusy(false);
        }
    }

    return (
        <main className="locked">
            <div className="lock-cover">
                <Brand />
                <svg viewBox="0 0 280 280" aria-hidden="true">
                    {Array.from({ length: 15 }, (_, i) =>
                        <rect key={i} x={30 + i * 6} y={30 + i * 6} width={220 - i * 12} height={220 - i * 12}
                            rx={55 - i * 3} transform={`rotate(${i * 5} 140 140)`} />)}
                    <path d="M131 136v-5a9 9 0 0 1 18 0v5 M127 136h26v20h-26z M140 144v5" strokeWidth="2.5" />
                </svg>
            </div>
            <form onSubmit={e => { e.preventDefault(); void submit(); }}>
                <span className="eyebrow">App lock</span>
                <h1>{recover ? "Use recovery code" : "Khata is locked"}</h1>
                <p className="small muted">{recover ? "Your saved code turns off app lock for this account in this browser. Set a new PIN in Settings."
                    : "Enter your six-digit PIN to continue."}</p>
                {recover ? <input key="code" aria-label="Recovery code" required autoComplete="off"
                    value={input} onChange={e => setInput(e.target.value)} /> :
                    <input key="pin" className="pin" aria-label="App PIN" type="password" inputMode="numeric"
                        autoComplete="off" maxLength={6} pattern="[0-9]{6}" required placeholder="••••••"
                        value={input} onChange={e => setInput(asciiDigits(e.target.value).replace(/\D/g, ""))} />}
                {waiting ? <small role="status">Try again in {Math.ceil((lock.retryAt - now) / 1000)} seconds.</small>
                    : error && <small role="alert" className="error">{error}</small>}
                <button type="submit" className="primary" disabled={waiting || busy}>{recover ? "Recover and disable lock" : "Unlock"}</button>
                {!recover && lock.device && <button type="button" disabled={busy} onClick={() => submit(true)}>Use device unlock</button>}
                <div className="between">
                    <button type="button" className="link" disabled={busy}
                        onClick={() => { setRecover(!recover); setError(""); setInput(""); }}>
                        {recover ? "Use PIN" : "Forgot PIN?"}
                    </button>
                    <button type="button" className="ghost" disabled={busy} onClick={signOut}>Sign out</button>
                </div>
            </form>
        </main>
    );
}
