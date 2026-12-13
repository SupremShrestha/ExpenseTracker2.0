import { useTouchActions } from "../../hooks/useTouchActions";
import { shiftMonth, monthLabel } from "../../utils/format";

export default function MonthNav({
    month,
    onChange,
}: {
    month: string;
    onChange: (m: string) => void;
}) {
    const previous = () => onChange(shiftMonth(month, -1));
    const next = () => onChange(shiftMonth(month, 1));
    const touch = useTouchActions({ left: next, right: previous });
    return (
        <div className="monthnav" {...touch}>
            <button
                onClick={previous}
                aria-label="Previous month"
            >
                ‹
            </button>
            <span className="label">{monthLabel(month)}</span>
            <button
                onClick={next}
                aria-label="Next month"
            >
                ›
            </button>
        </div>
    );
}
