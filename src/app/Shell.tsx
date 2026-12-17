import Updates from "../mobile/Updates";
import { android } from "../mobile/android";
import { WidgetSync } from "../mobile/Widgets";
import PrivacyTools from "../features/privacy/PrivacyTools";
import Notifications from "../features/notifications/Notifications";
import { region, subscribeRegion } from "../utils/region";
import { Brand } from "../components/brand/Brand";
import LazySection from "../components/ui/LazySection";
import { lazy, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { today } from "../utils/dates.ts";
import { useUndoDelete } from "../features/transactions/useUndoDelete";
import { useRoute, type Route } from "./useRoute";
import { syncNow, subscribeStatus, getStatus, getError } from "../services/sync/sync";
import TransactionSheet, { type Editor, type TransactionActions } from "../features/transactions/TransactionSheet";
import Home from "../features/dashboard/Home";
import Activity from "../features/transactions/Activity";
import Insights from "../features/insights/Insights";

const Plan = lazy(() => import("../features/planning/Plan"));
const Settings = lazy(() => import("../features/settings/Settings"));

const STATUS_LABEL = {
    idle: "Synced",
    local: "Local changes",
    syncing: "Syncing…",
    offline: "Offline",
    error: "Sync error",
};

const TABS: { route: Route; label: string }[] = [
    { route: "home", label: "Home" },
    { route: "activity", label: "Activity" },
    { route: "insights", label: "Insights" },
    { route: "plan", label: "Plan" },
    { route: "settings", label: "Settings" },
];

const TITLES: Record<Route, string> = {
    home: "Overview",
    activity: "Activity",
    insights: "Insights",
    plan: "Planning",
    settings: "Settings",
};

function Icon({ route }: { route: Route }) {
    const p = {
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
    } as const;
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" {...p}>
            {route === "home" && (
                <path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" />
            )}
            {route === "activity" && (
                <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            )}
            {route === "insights" && <path d="M6 20V11M12 20V4M18 20v-6" />}
            {route === "plan" && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="4" />
                </>
            )}
            {route === "settings" && (
                <>
                    <path d="M4 6h16M4 12h16M4 18h16" />
                    <circle cx="9" cy="6" r="2" fill="var(--surface)" />
                    <circle cx="15" cy="12" r="2" fill="var(--surface)" />
                    <circle cx="7" cy="18" r="2" fill="var(--surface)" />
                </>
            )}
        </svg>
    );
}

function SyncButton() {
    const status = useSyncExternalStore(subscribeStatus, getStatus);
    return (
        <button
            className="pill"
            onClick={syncNow}
            title={status === "error" ? getError() : status === "local" ? "Some changes are waiting for a Supabase migration" : "Tap to sync now"}
        >
            <span className={`dot dot-${status}`} />
            {STATUS_LABEL[status]}
        </button>
    );
}

export default function Shell({
    email,
    onSignOut,
}: {
    email: string | null;
    onSignOut: () => void;
}) {
    const { route, go } = useRoute();
    useSyncExternalStore(subscribeRegion, region);
    const [date, setDate] = useState(today);
    useEffect(() => {
        const refresh = () => setDate(today());
        const interval = window.setInterval(refresh, 60_000);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);
    const [month, setMonth] = useState(() => today().slice(0, 7)); // 'YYYY-MM'
    const [insightVisit, setInsightVisit] = useState(0);
    const [insightTarget, setInsightTarget] = useState<"budget" | "week" | "month">();
    const [focusDebt, setFocusDebt] = useState<string>();
    const [sheet, setSheet] = useState<Editor | null>(null);
    const { remove, feedback } = useUndoDelete();
    const actions = useMemo<TransactionActions>(() => ({
        edit: editing => {
            if (editing.splitId) {
                setFocusDebt(editing.splitId);
                window.location.hash = "/plan";
            } else setSheet({ editing });
        },
        duplicate: copy => setSheet({ editing: null, kind: copy.kind, copy }),
        remove,
    }), [remove]);

    useEffect(() => {
        function openShortcut() {
            const hash = window.location.hash;
            if (hash === "#/budget" || hash === "#/week" || hash === "#/month") {
                setMonth(today().slice(0, 7));
                setInsightTarget(hash === "#/budget" ? "budget" : hash === "#/week" ? "week" : "month");
                setInsightVisit(n => n + 1);
                window.location.replace("#/insights");
                return;
            }
            if (hash !== "#/add-expense" && hash !== "#/add-income") return;
            setSheet({ editing: null, kind: hash === "#/add-income" ? "income" : "expense" });
            window.history.replaceState(window.history.state, "", "#/home");
        }
        openShortcut();
        window.addEventListener("hashchange", openShortcut);
        return () => window.removeEventListener("hashchange", openShortcut);
    }, []);

    const addIncome = () => setSheet({ editing: null, kind: "income" });

    return (
        <>
            {android && <WidgetSync date={date} />}
            <header className="topbar">
                <div className="topbar-inner">
                    <button className="home-link" onClick={() => go("home")} aria-label="Khata home"><Brand /></button>
                    <nav className="tabbar" aria-label="Main">
                        <div className="tabbar-inner" style={{
                            "--tab-index": TABS.findIndex(t => t.route === route),
                            "--tab-count": TABS.length,
                        } as CSSProperties}>
                            {TABS.map((t) => (
                                <button
                                    key={t.route}
                                    aria-current={route === t.route ? "page" : undefined}
                                    className={`tab ${route === t.route ? "on" : ""}`}
                                    onClick={() => { setFocusDebt(undefined); setInsightTarget(undefined); go(t.route); }}
                                >
                                    <Icon route={t.route} />
                                    {t.label}
                                </button>
                            ))}
                        </div>
                    </nav>
                    <div className="header-tools">
                        <SyncButton />
                        <PrivacyTools />
                        <Notifications date={date} />
                    </div>
                </div>
            </header>

            <main className={`container view-${route}`}>
                {route !== "activity" && (
                    <div className="page-heading">
                        <h1>{TITLES[route]}</h1>
                        {route === "home" && (
                            <button className="primary new-entry"
                                onClick={() => setSheet({ editing: null, kind: "expense" })}>
                                <span aria-hidden="true">+</span> Add expense
                            </button>
                        )}
                    </div>
                )}
                {android && <Updates settings={route === "settings"} />}
                {route === "home" && (
                    <Home
                        month={month}
                        setMonth={setMonth}
                        actions={actions}
                        onAddIncome={addIncome}
                        date={date}
                        onBudget={() => { setInsightTarget("budget"); go("insights"); }}
                        onSeeAll={() => go("activity")}
                    />
                )}
                {route === "activity" && (
                    <Activity month={month} setMonth={setMonth} actions={actions}
                        onAdd={(kind, walletId) => setSheet({ editing: null, kind, walletId })} />
                )}
                {route === "insights" && (
                    <Insights key={insightVisit} target={insightTarget} date={date} month={month} setMonth={setMonth} />
                )}
                {route === "plan" && <LazySection><Plan date={date} focusId={focusDebt} /></LazySection>}
                {route === "settings" && (
                    <LazySection>
                        <Settings email={email} onSignOut={onSignOut} />
                    </LazySection>
                )}
            </main>

            {feedback}
            {sheet && (
                <TransactionSheet
                    key={sheet.editing?.id ?? "new"}
                    actions={actions}
                    editor={sheet}
                    onClose={() => setSheet(null)}
                />
            )}
        </>
    );
}
