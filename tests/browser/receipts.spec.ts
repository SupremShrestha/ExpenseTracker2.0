/// <reference types="node" />
import { expect, test } from "@playwright/test";

test("scan a local receipt, review, save, find and remove it", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2026-12-14T08:00:00Z"));
    await page.goto("/tests/browser/#/add-expense");
    const sheet = page.getByRole("dialog");
    const button = (name: string) => sheet.getByRole("button", { name, exact: true });
    const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 800;
        canvas.height = 520;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "black";
        ctx.font = "40px sans-serif";
        ["HIMAL CAFE", "Date 2026-12-12", "Coffee   250.00", "Cake   125.50", "TOTAL   375.50"].forEach(
            (line, i) => ctx.fillText(line, 60, 80 + i * 86));
        return canvas.toDataURL().split(",")[1];
    });
    await button("Receipt").click();
    const upload = sheet.getByLabel("Receipt file");
    await upload.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer: Buffer.from("bad") });
    await expect(sheet.getByRole("alert")).toBeVisible();
    await upload.setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await button("Scan").click();
    await expect(sheet.getByText("375.50", { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(sheet.getByLabel("Amount", { exact: true })).toHaveValue("");
    await page.screenshot({ path: info.outputPath("scan.png"), animations: "disabled" });
    await button("Apply these fields").click();
    await expect(sheet.getByLabel("Amount", { exact: true })).toHaveValue("375.5");
    await expect(sheet.getByLabel("Note")).toHaveValue("HIMAL CAFE");
    await expect(sheet.locator('input[type="date"]')).toHaveValue("2026-12-12");
    await button("Add expense").click();
    await expect(sheet).toBeHidden();
    await page.reload();
    await page.getByRole("navigation").getByText("Activity").click();
    await page.getByRole("button", { name: "Filters" }).click();
    await page.getByLabel("Only expenses with receipts").check();
    const row = page.getByRole("button", { name: /HIMAL CAFE/ });
    await expect(row).toContainText("Receipt");
    await row.click();
    await button("View receipt").click();
    await sheet.getByRole("region", { name: "Expense receipt" }).getByRole("button", { name: "Enlarge receipt" }).click();
    await expect(sheet.getByAltText("Close full receipt")).toBeVisible();
    await button("Remove").click();
    await button("Cancel").click();
    await row.click();
    await button("View receipt").click();
    await button("Remove").click();
    await button("Save changes").click();
    await expect(sheet).toBeHidden();
    await expect(row).toHaveCount(0);
    await page.getByLabel("Only expenses with receipts").uncheck();
    await expect(row).toContainText("375.50");
});
