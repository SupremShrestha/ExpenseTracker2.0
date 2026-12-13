import type { Subscription } from "../database/schema";
import { nextRenewal } from "../database/subscriptions.ts";
import { shiftMonth } from "../utils/format.ts";

function escapeText(value: string) {
    return value.replace(/([\\,;])/g, "\\$1").replace(/\r\n?|\n/g, "\\n");
}

// Fold long lines by octet count, keeping UTF-8 characters intact.
function fold(line: string) {
    const encoder = new TextEncoder();
    let result = "", length = 0;
    for (const char of line) {
        const bytes = encoder.encode(char).length;
        if (length + bytes > 75) {
            result += "\r\n ";
            length = 1;
        }
        result += char;
        length += bytes;
    }
    return result;
}

export function renewalCalendar(rows: Subscription[], today: string) {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
    const end = shiftMonth(today.slice(0, 7), 12) + today.slice(7);
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Khata//Renewals//EN", "CALSCALE:GREGORIAN"];
    for (const row of rows) {
        if (row.paused) continue;
        // Explicit dates retain end-of-month renewals on shorter months.
        let date = nextRenewal(row, today);
        while (date < end) {
            const day = date.replaceAll("-", "");
            lines.push(
                "BEGIN:VEVENT", "UID:" + row.id + "-" + day + "@khata", "DTSTAMP:" + stamp,
                "DTSTART:" + day + "T090000", "DURATION:PT15M", "TRANSP:TRANSPARENT",
                "SUMMARY:" + escapeText(row.name) + " renewal", "BEGIN:VALARM", "ACTION:DISPLAY",
                "TRIGGER:-P3D", "DESCRIPTION:Upcoming subscription renewal", "END:VALARM", "END:VEVENT",
            );
            date = nextRenewal(row, shiftMonth(date.slice(0, 7), 1) + "-01");
        }
    }
    return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
