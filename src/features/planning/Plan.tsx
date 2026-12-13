import Subscriptions from "./Subscriptions";
import Goals from "./Goals";
import Recurring from "./Recurring";

export default function Plan({ date }: { date: string }) {
    return (
        <div className="plan-grid">
            <Subscriptions date={date} />
            <Goals />
            <Recurring />
        </div>
    );
}
