import { expect, test } from "@playwright/test";

declare global {
    interface Window {
        widgetUpdates: Record<string, unknown>[];
        pinnedWidgets: string[];
        widgetTap: (action: string) => void;
        androidBack: () => void;
    }
}

test("Android alerts work without web notifications and recover after permission changes", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-04-14T09:00:00Z"));
    await page.addInitScript(() => {
        Object.defineProperty(window, "Notification", { value: undefined });
        Object.assign(window, {
            androidBridge: {},
            Capacitor: {
                PluginHeaders: [
                    { name: "KhataAlerts", methods: ["status", "request", "show", "openSettings", "schedule", "cancelReminders"]
                        .map(name => ({ name, rtype: "promise" })) },
                    { name: "Khata", methods: [{ name: "updateBudget", rtype: "promise" }] },
                    { name: "App", methods: [{ name: "addListener", rtype: "callback" }] },
                ],
                nativeCallback: () => "mock",
                nativePromise: async (plugin: string, method: string, params: { test: boolean }) => {
                    if (plugin !== "KhataAlerts") return;
                    if (method === "request") sessionStorage.setItem("permission", "granted");
                    if (method === "schedule") sessionStorage.setItem("schedule", JSON.stringify(params));
                    if (method === "cancelReminders") sessionStorage.removeItem("schedule");
                    if (method === "show") sessionStorage.setItem(params.test ? "test" : "alert", JSON.stringify(params));
                    if (method === "openSettings") sessionStorage.setItem("opened", "yes");
                    return { permission: sessionStorage.getItem("permission") ?? "default" };
                },
            },
        });
    });
    const toggle = page.getByLabel("Device notifications");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const setting = (key: string) => page.evaluate(k => sessionStorage.getItem(k), key);
    const resume = (state: string) => page.evaluate(value => {
        sessionStorage.setItem("permission", value);
        document.dispatchEvent(new Event("visibilitychange"));
    }, state);
    await page.goto("/tests/browser/#/settings");
    await expect(toggle).toBeEnabled();
    expect(await setting("permission")).toBeNull();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect.poll(() => setting("schedule")).toBe('{"dates":[],"time":"09:00"}');
    await page.getByLabel("Reminder time").fill("18:15");
    await expect.poll(() => setting("schedule")).toBe('{"dates":[],"time":"18:15"}');
    await page.reload();
    await expect(toggle).toBeChecked();
    await expect(page.getByLabel("Reminder time")).toHaveValue("18:15");
    await button("Send test notification").click();
    await expect(page.getByText("Test sent")).toBeVisible();
    expect(await setting("test")).toBe('{"test":true}');
    await resume("denied");
    await expect(toggle).not.toBeChecked();
    await button("Open notification settings").click();
    expect(await setting("opened")).toBe("yes");
    await resume("granted");
    await expect(toggle).toBeChecked();
    await button("Plan").click();
    await button("Subscriptions").click();
    await button("+ Subscription").click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Service").fill("Private name");
    await sheet.getByLabel("Price per bill").fill("250");
    await sheet.getByLabel("Billing cycle").selectOption("12");
    await sheet.getByLabel("First renewal").fill("2026-04-16");
    await button("Add subscription").click();
    await expect.poll(() => setting("schedule")).toBe('{"dates":["2026-04-16"],"time":"18:15"}');
    await button("Edit subscription Private name").click();
    await sheet.getByLabel("First renewal").fill("2026-04-17");
    await button("Save changes").click();
    await expect.poll(() => setting("schedule")).toBe('{"dates":["2026-04-17"],"time":"18:15"}');
    expect(await setting("alert")).toBeNull();
    await button("Notifications, 1 unread").click();
    await button("Dismiss Private name").click();
    await expect.poll(() => setting("schedule")).toBe('{"dates":[],"time":"18:15"}');
    await button("Done").click();
    await button("Settings").click();
    await toggle.click();
    await expect(button("Send test notification")).toHaveCount(0);
    await expect.poll(() => setting("schedule")).toBeNull();
});

test("Android widget bridge opens entries and budget, and only shares opted-in totals", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-16T09:00:00Z"));
    await page.addInitScript(() => {
        window.widgetUpdates = [];
        window.pinnedWidgets = [];
        Object.assign(window, {
            androidBridge: {},
            Capacitor: {
                PluginHeaders: [
                    { name: "Khata", methods: ["pin", "updateBudget"].map(name => ({ name, rtype: "promise" })) },
                    { name: "KhataAlerts", methods: ["status", "cancelReminders"].map(name => ({ name, rtype: "promise" })) },
                    { name: "App", methods: [{ name: "addListener", rtype: "callback" }] },
                ],
                nativePromise: async (_plugin: string, method: string, params: Record<string, string>) => {
                    if (method === "pin") window.pinnedWidgets.push(params.kind);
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
    for (const label of ["Quick Add", "Budget", "Total Balance", "Today", "This Week", "This Month"]) {
        await button("Pin " + label).click();
    }
    expect(await page.evaluate(() => window.pinnedWidgets)).toEqual(["quick", "budget", "balance", "today", "week", "month"]);
    await expect(page.getByText(/Touch and hold your home screen/)).toBeVisible();
    await expect.poll(snapshot).toEqual({});
    await page.getByLabel("Show amounts on the home screen").click();
    await expect(page.getByLabel("Show amounts on the home screen")).toBeChecked();
    const totals = (expenses: string, income: string, net: string, spentPercent: number | null) =>
        ({ expenses, income, net, spentPercent });
    const empty = totals("0.00", "0.00", "0.00", null);
    await expect.poll(snapshot).toEqual({
        date: "2026-12-16", balance: "0.00", today: empty, week: empty, month: empty,
        weekBars: [0, 0, 0, 0, 0, 0, 0], todayCount: 0,
    });
    await page.getByRole("heading", { name: "Home screen widgets" }).scrollIntoViewIfNeeded();
    await page.locator("section").filter({ has: page.getByRole("heading", { name: "Home screen widgets" }) })
        .first().screenshot({ path: test.info().outputPath("widget-choices.png") });
    await tap("activity");
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
    await tap("add-expense");
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Amount", { exact: true }).fill("50");
    await sheet.getByLabel("Note").fill("Private entry");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    const expense = totals("50.00", "0.00", "-50.00", null);
    await expect.poll(snapshot).toEqual({
        date: "2026-12-16", balance: "-50.00", today: expense, week: expense, month: expense,
        weekBars: [0, 0, 0, 100, 0, 0, 0], todayCount: 1,
    });
    await tap("add-income");
    await expect(page.getByRole("dialog", { name: "Add income" })).toBeVisible();
    await page.evaluate(() => window.androidBack());
    await expect(sheet).toHaveCount(0);
    await tap("week");
    const reports = page.getByRole("region", { name: "Financial reports" });
    await expect(reports.getByRole("button", { name: "Week", exact: true })).toHaveAttribute("aria-pressed", "true");
    await tap("month");
    await expect(reports.getByRole("button", { name: "Month", exact: true })).toHaveAttribute("aria-pressed", "true");
    await tap("home");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await tap("budget");
    await button("Set monthly budget").click();
    await sheet.getByLabel("Monthly limit").fill("210");
    await button("Save budget").click();
    await expect.poll(snapshot).toMatchObject({
        date: "2026-12-16", month: expense, allowance: "10.00", remaining: "160.00", over: false, percent: 23,
    });
    await button("Hide amounts").click();
    await expect.poll(snapshot).toEqual({});
    await button("Show amounts").click();
    await expect.poll(snapshot).toMatchObject({ allowance: "10.00" });
    await tap("add-expense");
    await sheet.getByLabel("Amount", { exact: true }).fill("170");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect.poll(snapshot).toMatchObject({
        date: "2026-12-16", month: { expenses: "220.00" }, allowance: "0.00", remaining: "10.00", over: true, percent: 100,
    });
    await tap("add-income");
    await sheet.getByLabel("Amount", { exact: true }).fill("500");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    const net = totals("220.00", "500.00", "280.00", 44);
    await expect.poll(snapshot).toMatchObject({ balance: "280.00", today: net, week: net, month: net });
    await button("Settings").click();
    await page.getByLabel("Nepali rupees (NPR)").check();
    await expect.poll(snapshot).toMatchObject({ month: { expenses: "Rs 220.00" }, balance: "Rs 280.00", remaining: "Rs 10.00" });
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
                    { name: "KhataAlerts", methods: methods("status", "cancelReminders") },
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
