import { test, expect } from "@playwright/test";

test("monthly limits, rollover, challenges and allowance persist and respect privacy", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2026-12-15T08:00:00Z"));
    const entry = (amount: number, spent_on: string) => ({
        amount, spent_on, id: crypto.randomUUID(), updated_at: "2026-12-15T08:00:00Z",
    });
    const backup = {
        app: "expense-tracker", version: 1,
        expenses: [entry(24000, "2026-11-17"), entry(8000, "2026-12-02"), entry(4500, "2026-12-11"),
            entry(2500, "2026-12-15"), entry(4000, "2026-12-27")],
    };
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const budget = page.getByRole("region", { name: "Monthly budget" });
    await page.goto("/tests/browser/#/settings");
    await page.getByText("Backup & restore").click();
    await page.locator('input[accept*="json"]').setInputFiles({
        name: "expenses.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
    });
    await expect(page.getByText(/Restored 5 new/)).toBeVisible();
    await button("Insights").click();
    await button("Budget").click();
    await button("Previous month").click();
    await button("Set monthly budget").click();
    await button("Save budget").click();
    await expect(dialog.getByRole("alert")).toContainText("greater than zero");
    await dialog.getByLabel("Monthly limit").fill("३०,०००");
    await dialog.getByLabel("Roll over unused budget").check();
    await dialog.getByLabel("Spend less (%)").fill("10");
    await dialog.getByLabel("No-spend days").fill("15");
    await button("Save budget").click();
    await expect(budget).toContainText("6,000.00");
    await button("Next month").click();
    await expect(budget).toContainText("36,000.00");
    await expect(budget.getByRole("heading")).toHaveText("1,000.00");
    await expect(budget).toContainText("31,000.00");
    const challenges = page.getByRole("region", { name: "Spending challenges" });
    await expect(challenges).toContainText("12 of 15");
    await expect(challenges).toContainText("21,600.00");
    await page.screenshot({ path: info.outputPath("budget.png"), animations: "disabled", fullPage: info.project.name === "desktop" });
    await budget.getByText("How this works").click();
    await expect(budget.getByText("17,000.00", { exact: true })).toBeVisible();
    await budget.getByText("How this works").click();
    await challenges.evaluate(node => node.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: info.outputPath("challenges.png"), animations: "disabled" });
    await button("Day 2, spent 8,000.00").click();
    await expect(challenges).toContainText("8,000.00 spent");
    await button("Hide amounts").click();
    await expect(budget).not.toContainText("36,000.00");
    await expect(challenges).not.toContainText("8,000.00");
    await expect(page.getByRole("region", { name: "Budget history" })).not.toContainText("24,000.00");
    await button("Show amounts").click();
    await button("Home").click();
    await page.reload();
    await page.getByRole("button", { name: /Daily allowance.*1,000.00/ }).click();
    await button("Edit budget").click();
    await dialog.getByLabel("Monthly limit").fill("10000");
    await button("Save budget").click();
    await expect(budget).toContainText("15,000.00 over");
    await expect(button("Notifications, 1 unread")).toBeVisible();
    if (info.project.name === "phone") {
        await page.setViewportSize({ width: 320, height: 640 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    }
    await button("Edit budget").click();
    page.once("dialog", d => d.accept());
    await button("Stop budget from this month").click();
    await expect(button("Set monthly budget")).toBeVisible();
    await button("Previous month").click();
    await expect(budget).toContainText("30,000.00");
});
