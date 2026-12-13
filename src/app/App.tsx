import { lazy } from "react";
import { useAuth } from "../features/auth/useAuth";
import LazySection from "../components/ui/LazySection";
import Login from "../features/auth/Login";
import ResetPassword from "../features/auth/ResetPassword";

const Account = lazy(() => import("./Account"));

export default function App() {
    const { loading, userId, session, recovering, finishRecovery } = useAuth();
    if (loading) return <p className="muted center" style={{ marginTop: 80 }}>Loading…</p>;
    if (recovering) return <ResetPassword onDone={finishRecovery} />;
    if (!userId) return <Login />;

    // Remount all live queries and form state before displaying another account.
    return (
        <LazySection key={userId}>
            <Account
                userId={userId}
                email={session?.user.email ?? null}
                authenticated={!!session}
            />
        </LazySection>
    );
}
