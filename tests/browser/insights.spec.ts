/// <reference types="node" />
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("monthly comparison, calendar, custom dates and statement downloads", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2026-03-13T12:00:00Z"));
    const row = () => ({ id: crypto.randomUUID(), updated_at: "2026-03-13T12:00:00Z" });
    const category = { ...row(), name: "Food", budget: 500 };
    const wallet = { ...row(), name: "Cash", opening_cents: 20000 };
    const backup = {
        app: "expense-tracker", version: 1, wallets: [wallet], categories: [category],
        expenses: [
            { ...row(), amount: 100, spent_on: "2026-02-10", category_id: category.id },
            { ...row(), amount: 700, spent_on: "2026-02-23" },
            { ...row(), note: "Breakfast", amount: 100, spent_on: "2026-03-02", category_id: category.id },
            { ...row(), note: "Momo", amount: 25.25, spent_on: "2026-03-13", category_id: category.id, wallet_id: wallet.id },
            { ...row(), note: "चिया", amount: 24.75, spent_on: "2026-03-13", category_id: category.id },
        ],
        income: [{ ...row(), note: "Salary", received_on: "2026-03-13", amount: 1250.50 }],
        recurring: [{ ...row(), note: "Rent", kind: "expense", day_of_month: 31, starts_on: "2026-01-01", amount: 300 }],
        transfers: [{ ...row(), from_wallet_id: null, to_wallet_id: wallet.id, amount_cents: 5000, transferred_on: "2026-03-13" }],
    };
    await page.goto("/tests/browser/#/settings");
    await page.getByText("Backup & restore").click();
    await page.locator('input[accept*="json"]').setInputFiles({
        name: "sample.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
    });
    await expect(page.getByText(/Restored 10 new/)).toBeVisible();
    await page.getByRole("button", { name: "Insights" }).click();
    const summary = page.getByRole("region", { name: "Spending comparison" });
    await expect(summary).toContainText("50% more");
    await expect(summary).toContainText("Food +50.00");
    await expect(summary).toContainText("357.69");
    await page.screenshot({ path: info.outputPath("summary.png"), animations: "disabled" });

    await page.getByRole("button", { name: "Calendar" }).click();
    const calendar = page.getByRole("region", { name: "Financial calendar" });
    await expect(calendar).toContainText("Net +1,200.50");
    await expect(calendar).toContainText("Income 1,250.50 · Spent 50.00");
    await expect(calendar).toContainText("Main → Cash");
    await page.screenshot({ path: info.outputPath("calendar.png"), animations: "disabled" });
    await calendar.getByRole("button", { name: /Mar 31, scheduled/ }).click();
    await expect(calendar.locator(".day-detail")).toContainText("Rent");
    await expect(calendar.locator(".day-detail")).toContainText("Net 0.00");
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(calendar.getByRole("button", { name: /Apr 30, scheduled/ })).toBeVisible();
    await page.getByRole("button", { name: "Previous month" }).click();

    await page.getByRole("button", { name: "Reports" }).click();
    const reports = page.getByRole("region", { name: "Financial reports" });
    await expect(reports).toContainText("4 transactions");
    await expect(reports).toContainText("+1,100.50");
    await page.screenshot({ path: info.outputPath("reports.png"), animations: "disabled" });
    for (const [name, ext, magic] of [["PDF", "pdf", "%PDF"], ["Excel", "xlsx", "PK"]]) {
        const button = reports.getByRole("button", { name: "Download " + name });
        const file = page.waitForEvent("download", { timeout: 12000 });
        await button.click();
        const download = await file;
        expect(download.suggestedFilename()).toBe(`Khata-2026-03-01-to-2026-03-31.${ext}`);
        const path = info.outputPath("statement." + ext);
        await download.saveAs(path);
        expect((await readFile(path)).subarray(0, magic.length).toString()).toBe(magic);
    }
    await reports.getByRole("button", { name: "Week", exact: true }).click();
    await expect(reports).toContainText("+1,200.50");
    await reports.getByRole("button", { name: "Year", exact: true }).click();
    await expect(reports).toContainText("+300.50");
    await reports.getByRole("button", { name: "Custom", exact: true }).click();
    await reports.getByLabel("From").fill("2026-03-13");
    await reports.getByLabel("Through").fill("2026-03-12");
    await expect(reports.getByRole("alert")).toBeVisible();
    await expect(reports.getByRole("button", { name: "Download PDF" })).toBeDisabled();
    await reports.getByLabel("Through").fill("2026-03-13");
    await expect(reports).toContainText("+1,200.50");
    if (info.project.name === "phone") await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
});
