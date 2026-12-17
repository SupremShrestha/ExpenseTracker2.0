import { expect, test } from "@playwright/test";

test("sign-in, password recovery and registration screens", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: /Reset password/ })).toBeVisible();
    await page.getByRole("button", { name: "Back to sign in" }).click();
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: /Create account/ })).toBeVisible();
});

test("create, reload, search, edit and delete an expense", async ({ page }) => {
    await page.goto("/tests/browser/");
    const sheet = page.getByRole("dialog");
    await page.getByRole("button", { name: "Add expense" }).click();
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect(sheet.getByRole("alert")).toBeVisible();
    await sheet.getByLabel("Amount").fill("45.25");
    await sheet.getByRole("button", { name: "+ New" }).click();
    await sheet.getByPlaceholder("New category name").fill("Transport");
    await sheet.getByRole("button", { name: "Create" }).click();
    await expect(sheet.getByRole("button", { name: "Transport", pressed: true })).toBeVisible();
    await sheet.getByPlaceholder("Note (optional)").fill("Bus fare");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect(page.locator(".spent")).toHaveText("45.25");

    await page.reload();
    await page.getByRole("button", { name: "Activity" }).click();
    const search = page.getByRole("searchbox", { name: "Search activity" });
    await search.fill("coffee");
    await expect(page.getByText("No matches.")).toBeVisible();
    await search.fill("transport");
    await page.getByText("Bus fare").click();
    await sheet.getByLabel("Amount").fill("50");
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("1 transaction", { exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Matching totals" })).toContainText("−50.00");
    await page.getByText("Bus fare").click();
    page.once("dialog", dialog => dialog.accept());
    await sheet.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("0 transactions")).toBeVisible();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.locator(".spent")).toHaveText("0.00");
});

test("income and goal changes update the displayed balances", async ({ page }) => {
    await page.goto("/tests/browser/");
    const sheet = page.getByRole("dialog");
    await page.getByRole("button", { name: "+ Add income" }).click();
    await sheet.getByLabel("Amount").fill("500");
    await sheet.getByPlaceholder(/Source/).fill("Salary");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByText("View income (1)").click();
    await expect(page.locator(".income-entries").getByRole("button", { name: /Salary/ })).toContainText("+500.00");
    await page.getByRole("button", { name: "Plan", exact: true }).click();
    await page.getByRole("button", { name: "+ Goal" }).click();
    await sheet.getByPlaceholder(/Goal name/).fill("Bicycle");
    await sheet.getByPlaceholder("Target amount").fill("200");
    await sheet.getByRole("button", { name: "Create" }).click();
    await page.getByRole("button", { name: "Add / take out" }).click();
    await sheet.getByLabel("Amount").fill("50");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("50.00 / 200.00 · 25%")).toBeVisible();
    await page.getByRole("button", { name: "Add / take out" }).click();
    await sheet.getByLabel("Amount").fill("10");
    await sheet.getByRole("button", { name: "Take out" }).click();
    await expect(page.getByText("40.00 / 200.00 · 20%")).toBeVisible();
});

test("navigation fits the viewport and the theme survives a reload", async ({ page }) => {
    await page.goto("/tests/browser/");
    for (const [tab, content] of [
        ["Home", "Total spent"], ["Activity", "No transactions to show."],
        ["Insights", "Yearly overview"], ["Plan", "+ Goal"], ["Settings", "Dark"],
    ]) {
        await page.getByRole("navigation").getByRole("button", { name: tab, exact: true }).click();
        await expect(page.getByText(content, { exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), tab)
            .toBeLessThanOrEqual(0);
    }
    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.getByRole("button", { name: "Dark", pressed: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("reduced motion keeps the selected tab aligned and opens sheets without animation", async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/tests/browser/");
    await page.getByRole("button", { name: "Activity", exact: true }).click();
    const tab = page.getByRole("button", { name: "Activity", exact: true });
    await expect(tab).toHaveAttribute("aria-current", "page");
    if (isMobile) {
        const offset = await tab.evaluate(el => {
            const bar = el.parentElement!;
            const pill = getComputedStyle(bar, "::before");
            const x = new DOMMatrix(pill.transform).m41 + bar.getBoundingClientRect().left;
            return { distance: Math.abs(el.getBoundingClientRect().left - x), duration: pill.transitionDuration };
        });
        expect(offset.distance).toBeLessThan(1);
        expect(offset.duration).toBe("0s");
    }
    await page.getByRole("button", { name: "Add expense" }).click();
    await expect(page.locator(".sheet")).toHaveCSS("animation-name", "none");
    await expect(page.getByRole("dialog")).toBeVisible();
});

test("mixed transactions reconcile across Activity, Home and Insights", async ({ page }) => {
    await page.goto("/tests/browser/#/activity");
    const sheet = page.getByRole("dialog");
    const totals = page.getByRole("group", { name: "Matching totals" });
    const types = page.getByRole("group", { name: "Transaction type" });
    await page.getByRole("button", { name: "Add income" }).click();
    await sheet.getByLabel("Amount").fill("0.30");
    await sheet.getByLabel("Source").fill("Rebate");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    for (const [amount, note] of [["0.10", "Bus"], ["0.20", "Tea"]]) {
        await page.getByRole("button", { name: "Add expense" }).click();
        await sheet.getByLabel("Amount").fill(amount);
        await sheet.getByLabel("Note").fill(note);
        await sheet.getByRole("button", { name: "Add expense" }).click();
        await expect(sheet).toBeHidden();
    }
    await expect(totals.locator("strong")).toHaveText(["0.30", "0.30", "0.00"]);
    await expect(page.locator(".dayhead")).toContainText("0.00");
    await types.getByRole("button", { name: "Expenses" }).click();
    await expect(page.getByText("Rebate")).toHaveCount(0);
    await expect(totals.locator("strong")).toHaveText(["0.00", "0.30", "−0.30"]);
    await types.getByRole("button", { name: "Income" }).click();
    await expect(page.getByText("1 transaction", { exact: true })).toBeVisible();
    await page.getByText("Rebate").click();
    await expect(sheet).toHaveAccessibleName("Edit income");
    await sheet.getByLabel("Amount").fill("1.005");
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(totals.locator("strong")).toHaveText(["1.01", "0.00", "+1.01"]);
    await page.reload();
    await expect(totals.locator("strong")).toHaveText(["1.01", "0.30", "+0.71"]);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.locator(".spent")).toHaveText("0.30");
    await expect(page.locator(".figures strong")).toHaveText(["1.01", "0.71", "70%"]);
    await expect(page.locator(".ledger").getByText("Rebate")).toBeVisible();
    await page.getByRole("button", { name: "Insights" }).click();
    await page.getByText("Yearly overview").click();
    await expect(page.getByText("Total: 0.30", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Activity", exact: true }).click();
    await page.getByText("Rebate").click();
    page.once("dialog", dialog => dialog.accept());
    await sheet.getByRole("button", { name: "Delete" }).click();
    await expect(totals.locator("strong")).toHaveText(["0.00", "0.30", "−0.30"]);
});

test("wallet opening balance, transfer, expense and wallet filters survive reload", async ({ page }) => {
    await page.goto("/tests/browser/");
    const panel = page.getByRole("region", { name: "Wallets" });
    const sheet = page.getByRole("dialog");
    const cash = panel.getByRole("button", { name: /Cash/ });
    await panel.getByRole("button", { name: "+ Wallet" }).click();
    await sheet.getByLabel("Wallet name").fill("Cash");
    await sheet.getByLabel("Opening balance").fill("120.50");
    await sheet.getByRole("button", { name: "Create wallet" }).click();
    await expect(cash).toContainText("120.50");
    await panel.getByRole("button", { name: "Transfer" }).click();
    await sheet.getByLabel("From").selectOption({ label: "Cash" });
    await sheet.getByLabel("To").selectOption({ label: "Main" });
    await sheet.getByLabel("Amount").fill("20");
    await sheet.getByRole("button", { name: "Transfer" }).click();
    await expect(cash).toContainText("100.50");
    await expect(page.locator(".spent")).toHaveText("0.00");
    await page.getByRole("button", { name: "Add expense" }).click();
    await sheet.getByLabel("Amount").fill("10.50");
    await sheet.getByLabel("Wallet").selectOption({ label: "Cash" });
    await sheet.getByLabel("Note").fill("Lunch");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect(cash).toContainText("90.00");
    await page.reload();
    await expect(panel).toContainText("All-time balance · 110.00");
    await expect(page.locator(".spent")).toHaveText("10.50");
    await page.getByRole("button", { name: "Activity", exact: true }).click();
    const filter = page.getByLabel("Filter by wallet");
    await filter.selectOption({ label: "Main" });
    await expect(page.getByText("No matches.")).toBeVisible();
    await filter.selectOption({ label: "Cash" });
    await page.getByRole("button", { name: "Add income" }).click();
    await expect(sheet.getByLabel("Wallet").locator("option:checked")).toHaveText("Cash");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.getByText("Lunch").click();
    await expect(sheet.getByLabel("Wallet").locator("option:checked")).toHaveText("Cash");
    await sheet.getByLabel("Wallet").selectOption({ label: "Main" });
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("No matches.")).toBeVisible();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(cash).toContainText("100.50");
    await panel.getByText("Transfers (1)").click();
    page.once("dialog", dialog => dialog.accept());
    await panel.getByRole("button", { name: "Delete" }).click();
    await expect(cash).toContainText("120.50");
});

test("shortcut, keypad and quick entry keep exact amounts and allow category review", async ({ page }, info) => {
    await page.goto("/tests/browser/#/add-expense");
    const sheet = page.getByRole("dialog", { name: "Add expense" });
    const pad = sheet.getByRole("group", { name: "Number pad" });
    await expect(sheet).toBeVisible();
    if (info.project.name === "desktop") {
        await expect(pad).toBeHidden();
        await sheet.getByRole("button", { name: "Show keypad" }).click();
    }
    await expect(pad).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Add expense" })).toBeInViewport();
    for (const name of ["2", "5", "Decimal point", "5", "6", "Backspace", "1"]) {
        await pad.getByRole("button", { name, exact: true }).click();
    }
    await expect(sheet.getByLabel("Amount")).toHaveValue("25.51");
    await sheet.getByRole("button", { name: "+ New" }).click();
    await sheet.getByPlaceholder("New category name").fill("Food");
    await sheet.getByRole("button", { name: "Create" }).click();
    await expect(sheet.getByRole("button", { name: "Food" })).toBeVisible();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(sheet).toBeHidden();
    await page.getByRole("button", { name: "Add expense" }).click();
    await sheet.getByRole("button", { name: "Quick entry" }).click();
    await sheet.getByLabel("Quick entry").fill("250 coffee");
    await expect(sheet.getByRole("button", { name: "Food", pressed: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Use form" }).click();
    await expect(sheet.getByLabel("Amount")).toHaveValue("250");
    await expect(sheet.getByLabel("Note")).toHaveValue("coffee");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect(page.locator(".ledger").getByRole("button", { name: /coffee/ })).toContainText("Food");
});

test("duplicate creates a draft, delete and undo restore the selected entry", async ({ page }) => {
    await page.goto("/tests/browser/#/add-income");
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Quick entry" }).click();
    await sheet.getByLabel("Quick entry").fill("125.25 Tutoring");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    const rows = page.locator(".ledger").getByRole("button", { name: /Tutoring/ });
    await rows.click();
    await sheet.getByRole("button", { name: "Duplicate" }).click();
    await expect(sheet).toHaveAccessibleName("Duplicate income");
    await expect(sheet.getByLabel("Amount")).toHaveValue("125.25");
    await expect(rows).toHaveCount(1);
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(rows).toHaveCount(2);
    await rows.first().click();
    page.once("dialog", dialog => dialog.accept());
    await sheet.getByRole("button", { name: "Delete" }).click();
    await expect(rows).toHaveCount(1);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows).toHaveCount(2);
    await page.reload();
    await expect(page.locator(".figures strong").first()).toHaveText("250.50");
});
