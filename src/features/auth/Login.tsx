import { android, authRedirect } from "../../mobile/android";
import { AuthLayout } from "./AuthLayout";
import { useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../../services/supabase";

type Mode = "signin" | "signup" | "forgot";

export default function Login() {
    const [mode, setMode] = useState<Mode>("signin");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [info, setInfo] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [busy, setBusy] = useState(false);

    function switchMode(m: Mode) {
        setMode(m);
        setShowPassword(false);
        setError("");
        setInfo("");
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError("");
        setInfo("");

        if (mode === "signin") {
            const { error: err } = await supabase.auth.signInWithPassword({
                email,
                password,
            });
            if (err) setError(err.message);
        } else if (mode === "signup") {
            const { data, error: err } = await supabase.auth.signUp({
                email,
                password,
                options: android ? { emailRedirectTo: authRedirect } : undefined,
            });
            if (err) setError(err.message);
            else if (!data.session)
                setInfo("Check your inbox to confirm your email before signing in.");
        } else {
            const { error: err } = await supabase.auth.resetPasswordForEmail(
                email,
                {
                    redirectTo: authRedirect,
                },
            );
            if (err) setError(err.message);
            else
                setInfo(
                    "If that email has an account, a reset link is on its way. Check your inbox and spam folder.",
                );
        }
        setBusy(false);
    }

    async function google() {
        setBusy(true);
        setError("");
        try {
            const { data, error: err } = await supabase.auth.signInWithOAuth({
                provider: "google",
                options: { redirectTo: authRedirect, skipBrowserRedirect: android },
            });
            if (err) setError(err.message);
            else if (android) {
                const { Browser } = await import("@capacitor/browser");
                await Browser.open({ url: data.url });
            }
        } catch {
            setError("Couldn’t start Google sign-in. Try again or use email.");
        } finally {
            setBusy(false);
        }
    }

    const signIn = mode === "signin";
    const forgot = mode === "forgot";
    return (
        <AuthLayout>
            <h1>{signIn ? "Welcome back" : forgot ? "Reset password" : "Create account"}<span>.</span></h1>
            <p className="muted">
                {signIn ? "Sign in to your personal ledger." : forgot
                    ? "Enter your email to get a password reset link."
                    : "Start keeping track of your money with Khata."}
            </p>
            {!forgot && (
                <>
                    <button className="google" disabled={busy} onClick={google}>
                        <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                            <path fill="#4285f4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.8h3.6c2.1-1.9 3.3-4.7 3.3-8.1"/>
                            <path fill="#34a853" d="M12 23c3 0 5.5-1 7.3-2.6l-3.6-2.8c-1 .7-2.2 1-3.7 1a6.6 6.6 0 0 1-6.2-4.5H2.1V17A11 11 0 0 0 12 23"/>
                            <path fill="#fbbc05" d="M5.8 14.1a6.7 6.7 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10z"/>
                            <path fill="#ea4335" d="M12 5.4c1.7 0 3.1.6 4.3 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9A6.6 6.6 0 0 1 12 5.4"/>
                        </svg>
                        Continue with Google
                    </button>
                    <div className="divider">or use email</div>
                </>
            )}
            <form onSubmit={submit}>
                <label htmlFor="email">Email address</label>
                <input id="email" type="email" autoComplete="email" required
                    placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
                {!forgot && (
                    <>
                        <div className="between">
                            <label htmlFor="password">Password</label>
                            {signIn && <button type="button" className="link" onClick={() => switchMode("forgot")}>Forgot password?</button>}
                        </div>
                        <div className="password">
                            <input id="password" type={showPassword ? "text" : "password"}
                                placeholder={signIn ? "Enter your password" : "At least 6 characters"}
                                autoComplete={signIn ? "current-password" : "new-password"}
                                minLength={6} required value={password} onChange={e => setPassword(e.target.value)} />
                            <button type="button" className="ghost" aria-label={showPassword ? "Hide password" : "Show password"}
                                onClick={() => setShowPassword(!showPassword)}>
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                                    <path d="M2 12Q12-3 22 12Q12 27 2 12Z" /><circle cx="12" cy="12" r="3"/>
                                    {showPassword && <path d="M3 3L21 21"/>}
                                </svg>
                            </button>
                        </div>
                    </>
                )}
                {error && <p role="alert" className="error">{error}</p>}
                {info && <p role="status" className="muted small">{info}</p>}
                <button className="primary" disabled={busy}>
                    {busy ? "Please wait…" : signIn ? "Sign in" : forgot ? "Send reset link" : "Create account"}
                    <span aria-hidden="true">→</span>
                </button>
            </form>
            <div className="auth-switch">
                {signIn ? "New to Khata? " : forgot ? "" : "Already have an account? "}
                <button className="link" onClick={() => switchMode(signIn ? "signup" : "signin")}>
                    {signIn ? "Create an account" : forgot ? "Back to sign in" : "Sign in"}
                </button>
            </div>
        </AuthLayout>
    );
}
