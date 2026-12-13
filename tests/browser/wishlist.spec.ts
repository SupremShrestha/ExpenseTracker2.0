/// <reference types="node" />
import { test, expect } from "@playwright/test";

test("wishlist savings, preview and a single recorded purchase persist across reloads", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2026-12-13T09:00:00Z"));
    await page.goto("/tests/browser/#/settings");
    const wallet = crypto.randomUUID();
    const stamp = { updated_at: "2026-12-13T08:00:00Z" };
    const data = {
        app: "expense-tracker", version: 1,
        wallets: [{ ...stamp, id: wallet, name: "Bank", opening_cents: 2000000 }],
        goals: [{ ...stamp, id: crypto.randomUUID(), name: "Travel", target: 5000, saved: 1000 }],
        categories: [{ ...stamp, id: crypto.randomUUID(), name: "Shopping" }],
        subscriptions: [{ ...stamp, id: crypto.randomUUID(), name: "Internet", first_due: "2026-12-20",
            amount_cents: 80000, interval_months: 1, paused: false, wallet_id: wallet }],
    };
    await page.getByText("Backup & restore").click();
    await page.locator('input[accept*="json"]').setInputFiles({
        name: "sample.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
    });
    await expect(page.getByText(/Restored 4 new/)).toBeVisible();
    await page.getByRole("navigation").getByText("Plan").click();
    await page.getByRole("button", { name: "Wishlist", exact: true }).click();
    const sheet = page.getByRole("dialog");
    const item = page.getByRole("article", { name: "Headphones" });
    await page.getByText("+ Add item").click();
    await sheet.getByLabel("Item name").fill("Headphones");
    await sheet.getByLabel("Estimated price").fill("10,000");
    await sheet.getByLabel("Already saved").fill("4000");
    await sheet.getByLabel("Target date").fill("2026-12-15");
    await sheet.getByLabel("Preferred wallet").selectOption({ label: "Bank" });
    await sheet.getByLabel("Product link").fill("https://example.com/headphones");
    await sheet.getByLabel("Item photo").setInputFiles("public/pwa-192x192.png");
    await expect(sheet.getByAltText("Item preview")).toBeVisible();
    await sheet.getByText("Add to wishlist").click();
    await expect(item).toContainText("6,000.00 left");
    await item.getByText("Set aside").click();
    await sheet.getByLabel("Amount").fill("500");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(item).toContainText("4,500.00 saved");
    await expect(page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
    await page.reload();
    await expect(item).toContainText("5,500.00 left");
    await expect(item.locator("img")).toHaveAttribute("src", /^data:image\/jpeg/);
    await page.screenshot({ path: info.outputPath("wishlist.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Goals", exact: true }).click();
    await expect(page.locator(".goal-summary")).toContainText("5,500.00");
    await page.getByText("Wishlist savings").click();
    await item.getByText("Review purchase").click();
    await sheet.getByLabel("Actual price").fill("9000.25");
    await sheet.getByLabel("Category").selectOption({ label: "Shopping" });
    await expect(sheet).toContainText("9,199.75");
    await page.screenshot({ path: info.outputPath("preview.png"), animations: "disabled" });
    await sheet.getByText("Cancel").click();
    await expect(item).toBeVisible();
    await expect(page.getByText("Purchase recorded in Activity.")).toHaveCount(0);
    await item.getByText("Review purchase").click();
    await sheet.getByLabel("Actual price").fill("9000.25");
    await sheet.getByLabel("Category").selectOption({ label: "Shopping" });
    await sheet.getByText("Record purchase").click();
    const archive = page.getByRole("region", { name: "Purchased" });
    await expect(archive).toContainText("9,000.25");
    await expect(page.getByRole("button", { name: "Notifications, 0 unread" })).toBeVisible();
    await page.reload();
    await expect(archive).toContainText("Headphones");
    await page.getByRole("navigation").getByText("Activity").click();
    await expect(page.getByRole("button", { name: /Headphones.*Shopping/ })).toHaveCount(1);
    await expect(page.getByRole("group", { name: "Matching totals" })).toContainText("9,000.25");
});

test("wishlist editing, ordering, sharing and cooling off fit a small display", async ({ page }, info) => {
    if (info.project.name === "phone") await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "share", { value: async ({ text }: { text: string }) => {
            sessionStorage.setItem("shared", text);
        } });
    });
    await page.goto("/tests/browser/#/plan");
    await page.getByRole("button", { name: "Wishlist", exact: true }).click();
    const sheet = page.getByRole("dialog");
    for (const name of ["Bicycle", "Lock"]) {
        await page.getByText("+ Add item").click();
        await sheet.getByLabel("Item name").fill(name);
        await sheet.getByLabel("Estimated price").fill("1000");
        await sheet.getByLabel("Notes").fill("Private");
        await sheet.getByLabel(/Wait 48/).check();
        await sheet.getByRole("button", { name: "Add to wishlist" }).click();
        await expect(sheet).toBeHidden();
    }
    const bike = page.getByRole("article", { name: "Bicycle" });
    await bike.getByText("Edit", { exact: true }).click();
    await sheet.getByLabel("Estimated price").fill("1500");
    await sheet.getByText("Save changes").click();
    await expect(bike).toContainText("1,500.00");
    await bike.getByText(/price history/).click();
    await expect(bike.getByText("1,000.00", { exact: true })).toBeVisible();
    await page.getByText("Reorder").click();
    await page.getByRole("button", { name: "Move Lock up" }).click();
    await expect(page.getByRole("article").first()).toContainText("Lock");
    if (info.project.name === "desktop") {
        await page.getByRole("button", { name: "Drag Bicycle" }).dragTo(page.getByRole("article", { name: "Lock" }));
        await expect(page.getByRole("article").first()).toContainText("Bicycle");
    }
    await page.getByText("Done", { exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await page.getByLabel("Select Bicycle").check();
    await page.getByText(/Share selected/).click();
    await expect(page.getByText("Wishlist shared.")).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("shared"))).toBe("Bicycle · 1,500.00");
    await bike.getByText("Review purchase").click();
    await expect(sheet.getByText("Record purchase")).toBeDisabled();
    await expect(sheet.getByText(/Waiting period ends/)).toBeVisible();
    await sheet.getByText("Cancel").click();
    await bike.getByText("Edit", { exact: true }).click();
    page.once("dialog", dialog => dialog.accept());
    await sheet.getByText("Delete").click();
    await expect(bike).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
});
