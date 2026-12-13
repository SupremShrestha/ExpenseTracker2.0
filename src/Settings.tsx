import { useTheme } from "./useTheme";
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

            <Categories />
            <DataTools />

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
