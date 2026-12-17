import PrivacyGate from "../features/privacy/PrivacyGate";
import { useEffect, useState } from "react";
import { supabase } from "../services/supabase";
import { startSync } from "../services/sync/sync";
import { openAccountDb, type AccountDb } from "../database/schema";
import { DbContext } from "../hooks/useDb";
import Shell from "./Shell";
import { android } from "../mobile/android";
import ReminderSync from "../mobile/ReminderSync";

export default function Account({ userId, email, authenticated }: {
    userId: string;
    email: string | null;
    authenticated: boolean;
}) {
    const [db, setDb] = useState<AccountDb | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let opened: AccountDb | undefined;
        openAccountDb(userId).then((account) => {
            if (cancelled) return account.close();
            opened = account;
            setDb(account);
        }).catch(() => {
            if (!cancelled) setFailed(true);
        });
        return () => {
            cancelled = true;
            opened?.close();
        };
    }, [userId]);

    useEffect(() => {
        if (db) return startSync(db, userId, authenticated ? supabase : null);
    }, [db, userId, authenticated]);

    if (failed) return (
        <p className="center">
            Couldn’t open local storage. <button onClick={() => location.reload()}>Retry</button>
        </p>
    );
    if (!db) return <p className="muted center">Loading…</p>;
    const signOut = () => supabase.auth.signOut();
    return (
        <DbContext.Provider value={db}>
            {android && <ReminderSync />}
            <PrivacyGate signOut={signOut}>
                <Shell email={email} onSignOut={signOut} />
            </PrivacyGate>
        </DbContext.Provider>
    );
}
