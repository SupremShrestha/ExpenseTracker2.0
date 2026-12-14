import { usePrivacy } from "./context";

export default function PrivacyTools() {
    const { lock, hidden, toggle, lockNow } = usePrivacy();
    const title = hidden ? "Show amounts" : "Hide amounts";
    return (
        <>
            <button className="bell" title={title} aria-label={title} onClick={toggle}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                    <circle cx="12" cy="12" r="3" />
                    {hidden && <path d="M3 3L21 21" />}
                </svg>
            </button>
            {lock && <button className="bell" title="Lock Khata" aria-label="Lock Khata" onClick={lockNow}>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <rect x="5" y="10" width="14" height="11" rx="3" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                </svg>
            </button>}
        </>
    );
}
