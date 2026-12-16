import { App } from "@capacitor/app";
import { Updater } from "./android";
import { useEffect, useState } from "react";
import { latestRelease, parseRelease } from "./release";

type Release = NonNullable<ReturnType<typeof parseRelease>>;

async function lookup() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
        const response = await fetch(latestRelease, {
            credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", signal: controller.signal,
        });
        if (response.status === 404) return { message: "No public releases yet." };
        if (response.status === 403 || response.status === 429) return { message: "GitHub is busy. Try again later." };
        if (!response.ok) throw new Error();
        const release = parseRelease(await response.json());
        if (!release) return { message: "The latest APK isn’t ready. Check again later." };
        return { release, message: "" };
    } catch {
        return { message: "Couldn’t check for updates. Check your connection and try again." };
    } finally {
        clearTimeout(timer);
    }
}

// Reuse the startup request across StrictMode effects and account unlocks.
const checkInterval = 60 * 60 * 1000;
let lastCheck = 0;
let request: ReturnType<typeof lookup> | undefined;
let dismissed = "";

export default function Updates({ settings }: { settings: boolean }) {
    const [installed, setInstalled] = useState<{ version: string; code: number }>();
    const [release, setRelease] = useState<Release>();
    const [busy, setBusy] = useState("Checking for updates…");
    const [message, setMessage] = useState("");
    const [ready, setReady] = useState("");
    const [hidden, setHidden] = useState(dismissed);
    const available = release && installed && release.code > installed.code;
    const downloaded = release && ready === release.sha256;

    const [checks, setChecks] = useState(0);
    function check() {
        setBusy("Checking for updates…");
        setMessage("");
        setChecks(n => n + 1);
    }

    useEffect(() => {
        let active = true;
        App.getInfo().then(async info => {
            if (!active) return;
            setInstalled({ version: info.version, code: Number(info.build) });
            if (checks || !request || Date.now() - lastCheck > checkInterval) {
                lastCheck = Date.now();
                request = lookup();
            }
            const result = await request;
            if (!active) return;
            setRelease(result.release);
            setMessage(result.message);
        }).catch(() => {
            if (active) setMessage("Couldn’t read the installed version.");
        }).finally(() => {
            if (active) setBusy("");
        });
        return () => { active = false; };
    }, [checks]);

    useEffect(() => {
        function resume() {
            if (!document.hidden && !busy && !downloaded && Date.now() - lastCheck > checkInterval) check();
        }
        document.addEventListener("visibilitychange", resume);
        return () => document.removeEventListener("visibilitychange", resume);
    }, [busy, downloaded]);

    async function update() {
        if (!available || busy) return;
        const { version, size, sha256 } = release;
        setMessage("");
        setBusy(downloaded ? "Opening installer…" : "Downloading and verifying…");
        try {
            if (downloaded) await Updater.install({ version, size, sha256 });
            else {
                await Updater.download({ version, size, sha256 });
                setReady(sha256);
            }
        } catch (error) {
            const code = (error as { code?: string })?.code;
            if (code === "PERMISSION") setMessage("Allow installs from Khata in Android settings, then try again.");
            else if (code === "INSTALLER") setMessage("Couldn’t open the Android installer. Try again.");
            else {
                setReady("");
                setMessage("Couldn’t download or verify the update. Try downloading again.");
            }
        } finally {
            setBusy("");
        }
    }

    if (!settings && (!available || hidden === release.sha256)) return null;
    return (
        <section className="card khata-update" aria-label={settings ? "About Khata" : "App update"}>
            {settings && <>
                <h3>About Khata</h3>
                <div className="between small muted">
                    <span>Installed {installed?.version ?? "—"}</span>
                    <span>Latest {release?.version ?? "—"}</span>
                </div>
            </>}
            {available && <>
                <strong>Khata {release.version} {downloaded ? "is ready to install" : "is available"}</strong>
                {release.notes && <div className="update-notes small">{release.notes}</div>}
                {downloaded && <small>Android may ask you to allow installs from Khata. Return here to confirm the update.</small>}
            </>}
            <div className="small muted" role="status">
                {busy || message || (release && !available ? "You’re up to date." : "")}
            </div>
            <div className="update-buttons">
                {available && <button className="primary" disabled={!!busy} onClick={update}>
                    {downloaded ? "Install update" : "Download update · " + (release.size / 1048576).toFixed(1) + " MB"}
                </button>}
                {settings ? <button disabled={!!busy} onClick={check}>Check for updates</button>
                    : <button className="ghost" onClick={() => {
                        if (!release) return;
                        dismissed = release.sha256;
                        setHidden(dismissed);
                    }}>Later</button>}
            </div>
        </section>
    );
}
