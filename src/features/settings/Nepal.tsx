import { bikramDate, region, setRegion } from "../../utils/region";
import { today } from "../../utils/dates";

export default function Nepal() {
    const { rupees, bikram } = region();
    return (
        <section className="card">
            <h3>Nepal</h3>
            <label className="check-line">
                <input type="checkbox" checked={rupees} onChange={e => setRegion("rupees", e.target.checked)} />
                Nepali rupees (NPR)
            </label>
            <small>Show amounts like Rs 1,25,000.00 on this device. Values stay the same.</small>
            <label className="check-line">
                <input type="checkbox" checked={bikram} onChange={e => setRegion("bikram", e.target.checked)} />
                Bikram Sambat dates
            </label>
            <small>Today is {bikramDate(today())}. Show BS alongside Gregorian dates in the calendar, entries and renewals.</small>
            <p className="small muted">Try <b>रु २५० चिया</b> in Quick entry.</p>
        </section>
    );
}
