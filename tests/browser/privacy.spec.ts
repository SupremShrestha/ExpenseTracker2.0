import { test, expect, type Page } from "@playwright/test";

const pin = "238491";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const locked = (page: Page) => page.getByRole("heading", { name: "Khata is locked" });

async function setup(page: Page, origin = "") {
    await page.goto(origin + "/tests/browser/#/settings");
    await button(page, "Set up app lock").click();
    await page.getByLabel("New PIN").fill(pin);
    await page.getByLabel("Confirm PIN").fill(pin);
    await page.getByLabel("Auto-lock after").selectOption("1");
    await button(page, "Continue").click();
    const code = await page.locator(".recovery-code").innerText();
    await page.getByLabel("I saved my recovery code").check();
    await button(page, "Enable app lock").click();
    await expect(locked(page)).toBeVisible();
    return code;
}

async function unlock(page: Page, value = pin) {
    await page.getByLabel("App PIN").fill(value);
    await button(page, "Unlock").click();
}

test("PIN protects shortcuts, reload and idle drafts, recovery removes only the lock", async ({ page }, info) => {
    await page.clock.install();
    const recovery = await setup(page);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("locked.png"), animations: "disabled" });
    await unlock(page, "000000");
    await expect(page.getByRole("alert")).toContainText("Incorrect PIN");
    await unlock(page);
    await expect(button(page, "Lock Khata")).toBeVisible();
    await button(page, "Lock Khata").click();
    await expect(locked(page)).toBeVisible();
    await page.goto("/tests/browser/#/add-expense");
    await page.reload();
    await expect(locked(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await unlock(page);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByLabel("Amount", { exact: true }).fill("34.50");
    await page.clock.fastForward(61_000);
    await expect(locked(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button(page, "Forgot PIN?").click();
    await page.getByLabel("Recovery code", { exact: true }).fill(recovery);
    await button(page, "Recover and disable lock").click();
    await expect(page.getByRole("navigation")).toBeVisible();
    await page.reload();
    await expect(page.locator(".spent")).toHaveText("0.00");
    await expect(button(page, "Lock Khata")).toHaveCount(0);
});

test("privacy masks totals, list entries, chart labels and reports across reloads", async ({ page }, info) => {
    await page.goto("/tests/browser/#/add-expense");
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Amount").fill("872.35");
    await sheet.getByLabel("Note").fill("Lunch");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect(page.locator(".spent")).toHaveText("872.35");
    await button(page, "Hide amounts").click();
    await expect(page.locator(".spent")).toHaveText("••••");
    await expect(page.getByRole("main")).not.toContainText("872.35");
    await expect(page.locator('[aria-label*="872.35"],[title*="872.35"]')).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".spent")).toHaveText("••••");
    await page.screenshot({ path: info.outputPath("hidden.png"), animations: "disabled" });
    await button(page, "Activity").click();
    await expect(page.getByRole("button", { name: /Lunch/ })).toContainText("••••");
    await expect(page.getByRole("main")).not.toContainText("872.35");
    await button(page, "Insights").click();
    await button(page, "Reports").click();
    await expect(page.getByRole("region", { name: "Financial reports" })).toContainText("••••");
    await button(page, "Show amounts").click();
    await expect(page.getByRole("main")).toContainText("872.35");
});

test("device verification works offline with PIN fallback", async ({ context, page, baseURL }) => {
    const session = await context.newCDPSession(page);
    await session.send("WebAuthn.enable");
    await session.send("WebAuthn.addVirtualAuthenticator", { options: {
        protocol: "ctap2", transport: "internal", hasUserVerification: true, hasResidentKey: true,
        isUserVerified: true, automaticPresenceSimulation: true,
    } });
    // WebAuthn needs a domain as the relying party ID.
    await setup(page, baseURL!.replace("127.0.0.1", "localhost"));
    await unlock(page);
    await button(page, "Enable device unlock").click();
    await page.getByLabel("Current PIN").fill(pin);
    await button(page, "Enable device unlock").click();
    await expect(locked(page)).toBeVisible();
    await context.setOffline(true);
    await button(page, "Use device unlock").click();
    await expect(button(page, "Remove device unlock")).toBeVisible();
    await button(page, "Lock Khata").click();
    await expect(locked(page)).toBeVisible();
    await unlock(page);
    await expect(button(page, "Lock Khata")).toBeVisible();
    if (page.viewportSize()!.width < 600) await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
});

test("locking another tab closes the open ledger and settings require the current PIN", async ({ page, context }) => {
    await setup(page);
    await unlock(page);
    await expect(button(page, "Lock Khata")).toBeVisible();
    const second = await context.newPage();
    await second.goto("/tests/browser/#/activity");
    await expect(locked(second)).toBeVisible();
    await unlock(second);
    await expect(second.getByRole("heading", { name: "Activity" })).toBeVisible();
    await button(second, "Lock Khata").click();
    await expect(locked(second)).toBeVisible();
    await page.bringToFront();
    await expect(locked(page)).toBeVisible();
    await unlock(page);
    await button(page, "Disable app lock").click();
    await page.getByLabel("Current PIN").fill("121212");
    await button(page, "Disable app lock").click();
    await expect(page.getByRole("alert")).toContainText("Incorrect PIN");
    await page.getByLabel("Current PIN").fill(pin);
    await button(page, "Disable app lock").click();
    await expect(button(page, "Set up app lock")).toBeVisible();
});
