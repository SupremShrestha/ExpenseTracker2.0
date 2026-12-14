import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-14T08:00:00Z"));
    await page.goto("/tests/browser/#/plan");
    await page.getByRole("button", { name: "Debts", exact: true }).click();
});

test("split a bill, collect a partial payment, undo and reconcile with Activity", async ({ page }, info) => {
    const sheet = page.getByRole("dialog");
    const section = page.getByRole("region", { name: "Debts and shared bills" });
    const card = page.getByRole("article", { name: "Dinner" });
    await section.getByText("Split bill").click();
    await sheet.getByLabel("Bill name").fill("Dinner");
    await sheet.getByLabel("Total bill").fill("1000");
    await sheet.getByLabel("Friend 1", { exact: true }).fill("Maya");
    await sheet.getByText("+ Add friend").click();
    await sheet.getByLabel("Friend 2", { exact: true }).fill("Sam");
    await sheet.getByLabel("Due date").fill("2026-12-16");
    await expect(sheet).toContainText("Your share 333.34");
    await page.screenshot({ path: info.outputPath("split.png"), animations: "disabled" });
    await sheet.getByText("Save split").click();
    await expect(card).toContainText("Maya owes you");
    await expect(section).toContainText("666.66");
    await card.getByRole("button", { name: "Settle with Maya" }).click();
    await sheet.getByLabel("Amount").fill("400");
    await sheet.getByText("Save payment").click();
    await expect(sheet.getByRole("alert")).toContainText("outstanding");
    await sheet.getByLabel("Amount").fill("200");
    await sheet.getByText("Save payment").click();
    await expect(section).toContainText("466.66");
    await page.reload();
    await expect(card).toContainText("133.33");
    await page.screenshot({ path: info.outputPath("debts.png"), animations: "disabled" });
    await page.getByRole("navigation").getByText("Activity").click();
    await expect(page.getByRole("group", { name: "Matching totals" })).toContainText("333.34");
    await page.getByRole("button", { name: /Dinner.*Your share/ }).click();
    await expect(card).toContainText("133.33");
    await card.getByText(/Payment history/).click();
    page.once("dialog", dialog => dialog.accept());
    await card.getByText("Undo", { exact: true }).click();
    await expect(section).toContainText("666.66");
    await page.getByRole("navigation").getByText("Home").click();
    await expect(page.getByRole("region", { name: "Wallets" })).toContainText("-1,000.00");
});

test("borrow, settle, split with a different payer and edit a custom amount", async ({ page }, info) => {
    if (info.project.name === "phone") await page.setViewportSize({ width: 320, height: 620 });
    const sheet = page.getByRole("dialog");
    const loan = page.getByRole("article", { name: "Anil" });
    await page.getByText("+ Loan").click();
    await sheet.getByText("I borrowed").click();
    await sheet.getByLabel("Borrowed from").fill("Anil");
    await sheet.getByLabel("Amount").fill("100.25");
    await sheet.getByText("Save loan").click();
    await loan.getByText("Settle", { exact: true }).click();
    await sheet.getByText("Save payment").click();
    await expect(loan).toContainText("100.25 of 100.25 paid");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await expect(loan).toBeHidden();
    await page.getByText("Split bill", { exact: true }).click();
    await sheet.getByLabel("Bill name").fill("Taxi");
    await sheet.getByLabel("Total bill").fill("300");
    await sheet.getByText("Custom amounts").click();
    await sheet.getByLabel("Friend 1", { exact: true }).fill("Sita");
    await sheet.getByLabel("Share 1").fill("180.50");
    await sheet.getByLabel("Paid by").selectOption({ label: "Sita" });
    await sheet.getByText("Save split").click();
    const bill = page.getByRole("article", { name: "Taxi" });
    await expect(bill).toContainText("You owe Sita");
    await expect(bill).toContainText("119.50");
    await bill.getByText("Edit").click();
    await sheet.getByLabel("Total bill").fill("350");
    await sheet.getByText("Save changes").click();
    await expect(bill).toContainText("169.50");
    await page.getByLabel("Search debts").fill("Sita");
    await expect(loan).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    page.once("dialog", dialog => dialog.accept());
    await bill.getByText("Delete").click();
    await expect(bill).toHaveCount(0);
});

test("a loan alone has a cash history and exports without spending", async ({ page }, info) => {
    const sheet = page.getByRole("dialog");
    await page.getByText("+ Loan").click();
    await sheet.getByLabel("Lent to").fill("Alex");
    await sheet.getByLabel("Amount").fill("875.10");
    await sheet.getByLabel("Due date").fill("2026-12-15");
    await sheet.getByText("Save loan").click();
    await expect(page.getByRole("article", { name: "Alex" })).toBeVisible();
    await page.getByRole("navigation").getByText("Insights").click();
    await page.getByRole("button", { name: "Calendar" }).click();
    await expect(page.locator(".day-detail")).toContainText("Lent");
    await expect(page.locator(".day-detail")).toContainText("Net 0.00");
    await page.getByRole("button", { name: /Dec 15, scheduled/ }).click();
    await expect(page.locator(".day-detail")).toContainText("Payment expected");
    await page.getByRole("button", { name: "Reports" }).click();
    await expect(page.locator(".statement-preview")).toContainText("Spent0.00");
    for (const [name, ext] of [["PDF", "pdf"], ["Excel", "xlsx"]]) {
        const download = page.waitForEvent("download");
        await page.getByRole("button", { name: "Download " + name }).click();
        const file = await download;
        await file.saveAs(info.outputPath("loan." + ext));
    }
});
