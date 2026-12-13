/// <reference types="node" />
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-04-14T09:00:00Z"));
});

test("subscription tracking, alerts and Nepali calendar persist across reloads", async ({ page }, info) => {
    await page.goto("/tests/browser/#/settings");
    await page.getByLabel("Nepali rupees").check();
    await page.getByLabel("Bikram Sambat dates").check();
    await page.reload();
    await expect(page.getByLabel("Bikram Sambat dates")).toBeChecked();
    await page.getByRole("button", { name: "Plan", exact: true }).click();
    await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
    const panel = page.getByRole("region", { name: "Subscriptions" });
    await panel.getByText("+ Subscription").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Service").fill("Music");
    await sheet.getByLabel("Price per bill").fill("२५०.५०");
    await sheet.getByLabel("Billing cycle").selectOption("3");
    await sheet.getByLabel("First renewal").fill("2026-04-16");
    await sheet.getByRole("button", { name: "Add subscription" }).click();
    await expect(panel).toContainText("Rs 1,002.00");
    await expect(panel).toContainText("3 Baisakh 2083 BS");
    const bell = page.getByRole("button", { name: "Notifications, 1 unread" });
    await expect(bell).toBeVisible();
    await page.screenshot({ path: info.outputPath("plan.png"), animations: "disabled" });
    const download = page.waitForEvent("download");
    await panel.getByText(/Download renewal/).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.ics$/);
    expect(await readFile(await file.path(), "utf8")).toContain("DTSTART:20260416T090000");
    await bell.click();
    await expect(sheet).toContainText("Music");
    await sheet.getByText("Mark all as read").click();
    // The sheet closes after IndexedDB commits. Reloading sooner can abort the write.
    await expect(sheet).toBeHidden();
    const emptyBell = page.getByRole("button", { name: "Notifications, 0 unread", exact: true });
    await expect(emptyBell).toBeVisible();
    await page.reload();
    await expect(panel).toContainText("Music");
    await expect(emptyBell).toBeVisible();
    await page.getByRole("button", { name: "Insights" }).click();
    await page.getByRole("button", { name: "Calendar", exact: true }).click();
    await page.getByRole("button", { name: /Apr 16, 3 Baisakh/ }).click();
    await expect(page.locator(".day-detail")).toContainText("Music");
    await expect(page.locator(".day-detail")).toContainText("Net Rs 0.00");
    await page.screenshot({ path: info.outputPath("nepal.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Plan", exact: true }).click();
    await panel.getByRole("button", { name: "Edit subscription Music" }).click();
    await sheet.getByLabel("Pause tracking").check();
    await sheet.getByText("Save changes").click();
    await expect(panel).toContainText("0 active");
    await expect(panel).toContainText("Paused");
    await panel.getByRole("button", { name: "Edit subscription Music" }).click();
    page.once("dialog", dialog => dialog.accept());
    await sheet.getByText("Delete").click();
    await expect(panel).not.toContainText("Music");
});

test("Nepali quick entry triggers both budget milestones with discreet opt-in alerts", async ({ page }, info) => {
    await page.addInitScript(() => {
        Object.defineProperty(window, "Notification", { value: class {
            static permission = "default";
            static async requestPermission() { return this.permission = "granted"; }
            constructor(title: string, options: { body: string }) {
                localStorage.setItem("test-alert", title + options.body);
            }
        } });
    });
    await page.goto("/tests/browser/#/settings");
    await page.getByLabel("Device notifications").click();
    await expect(page.getByLabel("Device notifications")).toBeChecked();
    await page.getByText("Manage categories & budgets").click();
    await page.getByPlaceholder("New category", { exact: true }).fill("Food");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const budget = page.getByLabel("Monthly budget for Food");
    await budget.fill("100");
    await budget.blur();
    await page.getByRole("navigation").getByText("Home").click();
    const sheet = page.getByRole("dialog");
    const add = async (value: string) => {
        await page.getByRole("button", { name: "Add expense" }).click();
        await sheet.getByText("Quick entry", { exact: true }).click();
        await sheet.getByLabel("Quick entry").fill(value + " चिया");
        await expect(sheet.getByRole("button", { name: "Food", pressed: true })).toBeVisible();
        await sheet.getByRole("button", { name: "Add expense" }).click();
        await expect(sheet).toBeHidden();
    };
    await add("रु ८०");
    const bell = page.getByRole("button", { name: "Notifications, 1 unread" });
    await expect(bell).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("test-alert"))).toBe("KhataOpen Khata to review your alerts.");
    await bell.click();
    await expect(sheet).toContainText("80% of budget reached");
    await sheet.getByText("Mark all as read").click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("button", { name: "Notifications, 0 unread" })).toBeVisible();
    await add("Rs 20");
    await bell.click();
    await expect(sheet).toContainText("100% of budget reached");
    await page.screenshot({ path: info.outputPath("alerts.png"), animations: "disabled" });
    await sheet.getByRole("button", { name: "Dismiss Food" }).click();
    await expect(sheet).toContainText("No unread alerts");
});
