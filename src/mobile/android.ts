import type { WidgetTotals } from "./widgetSpending";
import { Capacitor, registerPlugin } from "@capacitor/core";

export const android = Capacitor.getPlatform() === "android";
export const authRedirect = android ? "app.khata.ledger://auth/callback" : window.location.origin;

export const KhataAlerts = registerPlugin<{
    status(): Promise<{ permission: NotificationPermission }>;
    request(): Promise<{ permission: NotificationPermission }>;
    openSettings(): Promise<void>;
    show(options: { test: boolean }): Promise<void>;
    schedule(options: { dates: string[]; time: string }): Promise<void>;
    cancelReminders(): Promise<void>;
}>("KhataAlerts");

export type WidgetKind = "quick" | "budget" | "today" | "week" | "month" | "balance";
export type Snapshot = {
    date: string; balance: string;
    today: WidgetTotals; week: WidgetTotals; month: WidgetTotals;
    todayCount: number; weekBars: number[];
    allowance?: string; remaining?: string; over?: boolean; percent?: number;
};
export const Khata = registerPlugin<{
    updateBudget(snapshot: Snapshot | Record<string, never>): Promise<void>;
    pin(options: { kind: WidgetKind }): Promise<{ requested: boolean }>;
    exportFile(options: { filename: string; type: string; data: string }): Promise<void>;
}>("Khata");

type Download = { version: string; sha256: string; size: number };
export const Updater = registerPlugin<{
    download(update: Download): Promise<void>;
    install(update: Download): Promise<void>;
}>("Updater");

export function clearWidget() {
    if (android) void Khata.updateBudget({}).catch(() => console.warn("Could not clear the budget widget."));
}

export async function downloadFile(filename: string, blob: Blob) {
    if (android) {
        const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
        await Khata.exportFile({ filename, type: blob.type.split(";")[0] || "application/octet-stream", data });
        return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
