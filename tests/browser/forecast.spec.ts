/// <reference types="node" />
import { expect, test } from "@playwright/test";

test("forecast separates scheduled cash from daily spending scenarios", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2026-12-14T08:00:00Z"));
    const row = () => ({ id: crypto.randomUUID(), updated_at: "2026-12-14T08:00:00Z" });
    const wallet = { ...row(), name: "Cash", opening_cents: 500000 };
    const backup = {
        app: "expense-tracker", version: 1, wallets: [wallet],
        income: [
            { ...row(), note: "Pay", received_on: "2026-12-14", amount: 45000 },
            { ...row(), note: "Bonus", received_on: "2026-12-25", amount: 35000 },
        ],
        expenses: [{ ...row(), note: "Tuition", amount: 10000, spent_on: "2027-01-04" }],
        subscriptions: [{ ...row(), name: "Music", amount_cents: 50000, first_due: "2026-12-19",
            wallet_id: wallet.id, interval_months: 1, paused: false }],
        recurring: [{ ...row(), note: "Rent", kind: "expense", day_of_month: 17, starts_on: "2026-12-17", amount: 15000 }],
        transfers: [{ ...row(), from_wallet_id: null, to_wallet_id: wallet.id, amount_cents: 200000, transferred_on: "2026-12-23" }],
        goals: [{ ...row(), name: "Trip", saved: 5000, target: 25000 }],
    };
    await page.goto("/tests/browser/#/settings");
    await page.getByText("Backup & restore").click();
    await page.locator('input[accept*="json"]').setInputFiles({
        name: "sample.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
    });
    await expect(page.getByText(/Restored 8 new/)).toBeVisible();
    await page.getByRole("button", { name: "Insights" }).click();
    const tab = (name: string) => page.getByRole("button", { name, exact: true });
    await tab("Forecast").click();
    const view = page.getByRole("region", { name: "Cash flow forecast" });
    const wallets = view.getByRole("region", { name: "Wallet projections" });
    await expect(view.getByRole("heading", { name: "59,500.00" })).toBeVisible();
    await expect(view.getByRole("region", { name: "Daily spending estimate" })).toContainText("650.00");
    await expect(wallets).toContainText("53,000.00");
    await expect(wallets).toContainText("6,500.00");
    await expect(view).toContainText("Main → Cash");
    await page.screenshot({ path: info.outputPath("forecast.png"), animations: "disabled", fullPage: info.project.name === "desktop" });
    const chart = view.getByRole("slider", { name: "Inspect daily closing balance" });
    await expect(chart).toHaveAttribute("aria-valuetext", "34,500.00 on Dec 19");
    await chart.press("End");
    await expect(chart).toHaveAttribute("aria-valuetext", "59,500.00 on Jan 12");
    await tab("7 days").click();
    await expect(view.getByRole("heading", { name: "34,500.00" })).toBeVisible();
    await expect(view).not.toContainText("Tuition");
    const input = view.getByLabel("Try extra spending per day");
    await input.fill("-12");
    await expect(view.getByRole("alert")).toBeVisible();
    await input.fill("५०००");
    await expect(view).toContainText("First negative closing balance on Dec 20");
    await expect(wallets).toContainText("30,000.00");
    await tab("Reset").click();
    await expect(input).toHaveValue("");
    await tab("90 days").click();
    await expect(view.getByRole("heading", { name: "28,500.00" })).toBeVisible();
    if (info.project.name === "phone") await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    await tab("Reports").click();
    await tab("Forecast").click();
    await expect(view.getByRole("heading", { name: "59,500.00" })).toBeVisible();
});
