import Flow from "./Flow";
import type { ReactNode } from "react";
import { useTheme } from "./useTheme";

export function Brand() {
    return <span className="brand"><img src="/icon.svg" alt="" />Khata</span>;
}

export function AuthLayout({ children }: { children: ReactNode }) {
    const { theme, cycle } = useTheme();
    return (
        <main className="auth">
            <div className="cover">
                <Flow />
                <div className="cover-type">
                    <Brand />
                    <div className="cover-sub">Personal expense tracker</div>
                </div>
            </div>
            <div className="auth-page">
                <button className="theme-button ghost" onClick={cycle}
                    aria-label={`Theme: ${theme}. Change theme`} title="Change theme">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 3v18a9 9 0 0 0 0-18" fill="currentColor" />
                    </svg>
                    {theme === "system" ? "Auto" : theme === "dark" ? "Dark" : "Light"}
                </button>
                <div className="auth-card">{children}</div>
            </div>
        </main>
    );
}
