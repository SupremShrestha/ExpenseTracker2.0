import { useState } from "react";
import Subscriptions from "./Subscriptions";
import Goals from "./Goals";
import Recurring from "./Recurring";
import Wishlist from "./Wishlist";
import "./planning.css";

const sections = ["Goals", "Wishlist", "Subscriptions", "Recurring"] as const;
type Section = typeof sections[number];

function initial(): Section {
    try {
        const section = sessionStorage.getItem("plan-section");
        return sections.find(s => s === section) ?? "Goals";
    } catch { return "Goals"; }
}

export default function Plan({ date }: { date: string }) {
    const [section, setSection] = useState(initial);
    function select(s: Section) {
        setSection(s);
        try { sessionStorage.setItem("plan-section", s); } catch { /* Session storage may be disabled. */ }
    }
    return (
        <>
            <div className="plan-tabs" role="group" aria-label="Planning tools">
                {sections.map(s => (
                    <button key={s} aria-pressed={section === s} onClick={() => select(s)}>{s}</button>
                ))}
            </div>
            {section === "Goals" && <Goals openWishlist={() => select("Wishlist")} />}
            {section === "Wishlist" && <Wishlist date={date} />}
            {section === "Subscriptions" && <Subscriptions date={date} />}
            {section === "Recurring" && <Recurring />}
        </>
    );
}
