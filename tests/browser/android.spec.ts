import { expect, test } from "@playwright/test";

declare global {
    interface Window {
        widgetUpdates: Record<string, string>[];
        widgetTap: (action: string) => void;
        androidBack: () => void;
    }
}

test("Android widget bridge opens entries and budget, and only shares opted-in totals", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-16T09:00:00Z"));
    await page.addInitScript(() => {
        window.widgetUpdates = [];
        Object.assign(window, {
            androidBridge: {},
            Capacitor: {
                PluginHeaders: [
                    { name: "Khata", methods: ["pin", "updateBudget"].map(name => ({ name, rtype: "promise" })) },
                    { name: "App", methods: [{ name: "addListener", rtype: "callback" }] },
                ],
                nativePromise: async (_plugin: string, method: string, params: Record<string, string>) => {
                    if (method === "updateBudget") window.widgetUpdates.push(JSON.parse(JSON.stringify(params)));
                    return { requested: false };
                },
                nativeCallback: (_plugin: string, _method: string, params: { eventName: string }, cb: (e: object) => void) => {
                    if (params.eventName === "appUrlOpen") window.widgetTap = action => cb({ url: "app.khata.ledger://widget/" + action });
                    if (params.eventName === "backButton") window.androidBack = () => cb({ canGoBack: false });
                    return params.eventName;
                },
            },
        });
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const snapshot = () => page.evaluate(() => window.widgetUpdates.at(-1));
    const tap = (action: string) => page.evaluate(a => window.widgetTap(a), action);
    await page.goto("/tests/browser/#/settings");
    await button("Pin Quick Add").click();
    await expect(page.getByText(/Touch and hold your home screen/)).toBeVisible();
    await expect.poll(snapshot).toEqual({});
    await page.getByLabel("Show amounts on the home screen").click();
    await expect(page.getByLabel("Show amounts on the home screen")).toBeChecked();
    await expect.poll(snapshot).toEqual({ date: "2026-12-16", spent: "0.00", todaySpent: "0.00" });
    await tap("activity");
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
    await tap("add-expense");
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Amount", { exact: true }).fill("50");
    await sheet.getByLabel("Note").fill("Private entry");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect.poll(snapshot).toEqual({ date: "2026-12-16", spent: "50.00", todaySpent: "50.00" });
    await tap("add-income");
    await expect(page.getByRole("dialog", { name: "Add income" })).toBeVisible();
    await page.evaluate(() => window.androidBack());
    await expect(sheet).toHaveCount(0);
    await tap("budget");
    await button("Set monthly budget").click();
    await sheet.getByLabel("Monthly limit").fill("210");
    await button("Save budget").click();
    await expect.poll(snapshot).toEqual({
        date: "2026-12-16", spent: "50.00", allowance: "10.00", remaining: "160.00", over: false, percent: 23,
    });
    await button("Hide amounts").click();
    await expect.poll(snapshot).toEqual({});
    await button("Show amounts").click();
    await expect.poll(snapshot).toMatchObject({ allowance: "10.00" });
    await tap("add-expense");
    await sheet.getByLabel("Amount", { exact: true }).fill("170");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect.poll(snapshot).toEqual({
        date: "2026-12-16", spent: "220.00", allowance: "0.00", remaining: "10.00", over: true, percent: 100,
    });
    await button("Settings").click();
    await page.getByLabel("Nepali rupees (NPR)").check();
    await expect.poll(snapshot).toMatchObject({ spent: "Rs 220.00", remaining: "Rs 10.00" });
    await button("Set up app lock").click();
    await page.getByLabel("New PIN").fill("173429");
    await page.getByLabel("Confirm PIN").fill("173429");
    await button("Continue").click();
    await page.getByLabel("I saved my recovery code").check();
    await button("Enable app lock").click();
    await expect.poll(snapshot).toEqual({});
    await tap("add-expense");
    await expect(sheet).toHaveCount(0);
    await page.getByLabel("App PIN").fill("173429");
    await button("Unlock").click();
    await expect(sheet).toBeVisible();
    await expect.poll(snapshot).toEqual({});
});

test("Android offers verified releases on launch and supports manual checks and installation retries", async ({ page }) => {
    let checks = 0;
    let tag = "v1.1.1";
    await page.route("https://api.github.com/repos/SupremShrestha/ExpenseTracker2.0/releases/latest", route => {
        checks++;
        if (!tag) return route.fulfill({ status: 404, json: {} });
        return route.fulfill({ json: {
            tag_name: tag, draft: false, prerelease: false, body: "Faster monthly reports",
            assets: [{ name: "Khata.apk", state: "uploaded", size: 8388608, digest: "sha256:" + "a".repeat(64) }],
        } });
    });
    await page.addInitScript(() => {
        const methods = (...names: string[]) => names.map(name => ({ name, rtype: "promise" }));
        let attempts = 0;
        Object.assign(window, {
            androidBridge: {},
            Capacitor: {
                PluginHeaders: [
                    { name: "App", methods: [...methods("getInfo"), { name: "addListener", rtype: "callback" }] },
                    { name: "Khata", methods: methods("updateBudget") },
                    { name: "Updater", methods: methods("download", "install") },
                ],
                nativeCallback: () => "mock",
                nativePromise: async (plugin: string, method: string, params: object) => {
                    if (method === "getInfo") return { version: "1.1.0", build: "31001000" };
                    if (plugin === "Updater") {
                        sessionStorage.setItem(method, JSON.stringify(params));
                        if (method === "install" && !attempts++) throw Object.assign(new Error(), { code: "PERMISSION" });
                    }
                },
            },
        });
    });
    await page.goto("/tests/browser/");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const notice = page.getByRole("region", { name: "App update" });
    await expect(notice).toContainText("Faster monthly reports");
    expect(checks).toBe(1);
    await button("Later").click();
    await expect(notice).toHaveCount(0);
    await button("Settings").click();
    const about = page.getByRole("region", { name: "About Khata" });
    await expect(about).toContainText("Installed 1.1.0");
    await expect(about).toContainText("Latest 1.1.1");
    expect(await page.evaluate(() => sessionStorage.getItem("download"))).toBeNull();
    await button("Download update · 8.0 MB").click();
    await expect(button("Install update")).toBeEnabled();
    const expected = { version: "1.1.1", sha256: "a".repeat(64), size: 8388608 };
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("download")!))).toEqual(expected);
    expect(await page.evaluate(() => sessionStorage.getItem("install"))).toBeNull();
    await button("Install update").click();
    await expect(about).toContainText("Allow installs from Khata");
    await button("Install update").click();
    await expect(about).not.toContainText("Allow installs from Khata");
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("install")!))).toEqual(expected);
    tag = "v1.1.0";
    await button("Check for updates").click();
    await expect(about).toContainText("You’re up to date.");
    await expect(button("Install update")).toHaveCount(0);
    tag = "";
    await button("Check for updates").click();
    await expect(about).toContainText("No public releases yet.");
    expect(checks).toBe(3);
});

test("web sessions never contact GitHub for Android updates", async ({ page }) => {
    let requests = 0;
    await page.route("https://api.github.com/**", route => {
        requests++;
        return route.abort();
    });
    await page.goto("/tests/browser/#/settings");
    await expect(page.getByRole("heading", { name: "Appearance" })).toBeVisible();
    await expect(page.getByText("About Khata")).toHaveCount(0);
    expect(requests).toBe(0);
});
