import { android } from "../../mobile/android";
import Widgets from "../../mobile/Widgets";
import PrivacySettings from "../privacy/PrivacySettings";
import { NotificationSettings } from "../notifications/Notifications";
import Nepal from "./Nepal";
import { useTheme } from "../../hooks/useTheme";
import Categories from "./Categories";
import DataTools from "./DataTools";

const THEME_LABEL = {
    system: "System",
    light: "Light",
    dark: "Dark",
};

export default function Settings({
    email,
    onSignOut,
}: {
    email: string | null;
    onSignOut: () => void;
}) {
    const { theme, setTheme } = useTheme();

    return (
        <>
            <section className="card">
                <h3>Appearance</h3>
                <div className="theme-picker" role="group" aria-label="Appearance">
                    {(["system", "light", "dark"] as const).map(option => (
                        <button key={option} aria-pressed={theme === option}
                            onClick={() => setTheme(option)}>
                            {THEME_LABEL[option]}
                        </button>
                    ))}
                </div>
            </section>

            <PrivacySettings />
            {android && <Widgets />}
            <Categories />
            <NotificationSettings />
            <Nepal />
            <DataTools />
            <details>
                <summary><b>Entry shortcuts</b></summary>
                <p>Choose Quick entry and type <b>250 coffee</b>. Check the suggested category before saving.</p>
                <p>Tap a transaction to edit. On a touch screen, swipe right to edit or left to reveal Delete. You have 10 seconds to undo a deletion.</p>
                <p>Hold a transaction to copy it with today’s date. You can also select Duplicate in the editor.</p>
                <p>Swipe the month heading to move between months.</p>
            </details>

            <section className="card">
                <h3>Account</h3>
                <div
                    style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                    }}
                >
                    <span
                        className="muted"
                        style={{
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                        }}
                    >
                        {email ?? "Offline"}
                    </span>
                    <button onClick={onSignOut}>Sign out</button>
                </div>
            </section>

            <p className="muted small center">
                Your data lives on this device and syncs to your account
                whenever you're online.
            </p>
        </>
    );
}
