import NepaliDate from "nepali-date-converter";
import { isDate } from "./validation.ts";

type Option = "rupees" | "bikram";
function read(key: Option) {
    try { return localStorage.getItem("khata:" + key) === "on"; }
    catch { return false; }
}

let options = { rupees: read("rupees"), bikram: read("bikram") };
const listeners = new Set<() => void>();
export const region = () => options;
export function subscribeRegion(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function setRegion(key: Option, enabled: boolean) {
    options = { ...options, [key]: enabled };
    try { localStorage.setItem("khata:" + key, enabled ? "on" : "off"); }
    catch { /* Apply for this session when storage is disabled. */ }
    listeners.forEach(fn => fn());
}

export function bikramDate(date: string) {
    if (!isDate(date)) return "";
    try {
        return NepaliDate.fromAD(new Date(date + "T12:00:00")).format("D MMMM YYYY", "en") + " BS";
    } catch {
        // Older dates may be outside the converter's calendar data.
        return "";
    }
}

export function alternateDate(date: string) {
    return region().bikram ? bikramDate(date) : "";
}
