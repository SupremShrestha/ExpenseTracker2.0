import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../services/supabase';
import { android, KhataAlerts } from "../../mobile/android";

const CACHE_KEY = 'last-user-id';

// Read the URL once, before the Supabase client clears it, so we reliably
// notice that the user arrived from a password-reset email.
const startedInRecovery =
    typeof window !== 'undefined' &&
    /type=recovery/.test(window.location.hash + window.location.search);

export function useAuth() {
    const [session, setSession] = useState<Session | null>(null);
    const [online, setOnline] = useState(navigator.onLine);
    const [loading, setLoading] = useState(true);
    const [recovering, setRecovering] = useState(startedInRecovery);

    useEffect(() => {
        const updateOnline = () => setOnline(navigator.onLine);
        window.addEventListener('online', updateOnline);
        window.addEventListener('offline', updateOnline);
        updateOnline();

        const { data } = supabase.auth.onAuthStateChange((event, s) => {
            // INITIAL_SESSION also covers a cold start with no saved session.
            const switched = s && s.user.id !== localStorage.getItem(CACHE_KEY);
            const signedOut = event === "SIGNED_OUT" || (event === "INITIAL_SESSION" && !s && navigator.onLine);
            if (android && (switched || signedOut)) {
                void KhataAlerts.cancelReminders().catch(() => console.warn("Could not cancel reminders."));
            }
            setSession(s);
            setLoading(false);
            if (event === 'PASSWORD_RECOVERY') setRecovering(true);
            if (s) localStorage.setItem(CACHE_KEY, s.user.id);
            if (event === 'SIGNED_OUT') {
                localStorage.removeItem(CACHE_KEY);
                setRecovering(false);
            }
        });
        return () => {
            data.subscription.unsubscribe();
            window.removeEventListener('online', updateOnline);
            window.removeEventListener('offline', updateOnline);
        };
    }, []);

    // Offline with an expired token: the session can't refresh, but you
    // should still be able to open the app and log expenses.
    const offlineUser =
        !online ? localStorage.getItem(CACHE_KEY) : null;

    return {
        session,
        loading,
        userId: session?.user.id ?? offlineUser,
        recovering,
        finishRecovery: () => setRecovering(false),
    };
}
