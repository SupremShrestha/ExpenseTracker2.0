import Goals from "./Goals";
import Recurring from "./Recurring";

export default function Plan() {
    return (
        <div className="plan-grid">
            <Goals />
            <Recurring />
        </div>
    );
}
