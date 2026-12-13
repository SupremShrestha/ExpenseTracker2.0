import { expect, test, type Locator } from "@playwright/test";

// Drive touch events through Chromium so scrolling, pointer cancellation
// and synthesized clicks behave as they do in the installed web app.
test("phone gestures navigate months, edit, duplicate and reveal delete", async ({ page, context }) => {
    await page.goto("/tests/browser/#/add-expense");
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await sheet.getByLabel("Amount").fill("20");
    await sheet.getByLabel("Note").fill("Train");
    await sheet.getByRole("button", { name: "Add expense" }).click();
    await expect(sheet).toBeHidden();
    const session = await context.newCDPSession(page);
    async function gesture(target: Locator, dx: number) {
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        if (!box) throw new Error("Gesture target is hidden");
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        if (dx === 0) {
            await expect(sheet).toHaveAccessibleName("Duplicate expense");
        } else {
            for (let i = 1; i <= 5; i++) {
                await session.send("Input.dispatchTouchEvent", {
                    type: "touchMove", touchPoints: [{ x: x + dx * i / 5, y }],
                });
            }
        }
        // Rest before lifting so Chromium does not interpret the synthetic
        // burst as a fling and consume the next tap to stop momentum.
        if (dx !== 0) await page.waitForTimeout(160);
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }

    const month = page.locator(".monthnav .label");
    const original = await month.innerText();
    await gesture(month, 85);
    await expect(month).not.toHaveText(original);
    await gesture(month, -85);
    await expect(month).toHaveText(original);

    await page.getByRole("navigation").getByRole("button", { name: "Activity", exact: true }).tap();
    // Home also shows the Train row under "Recent activity" until routing completes.
    await expect(page.getByRole("heading", { name: "Activity", exact: true, level: 1 })).toBeVisible();
    const row = page.locator("main.view-activity").getByRole("button", { name: /Train/ });
    await expect(row).toBeVisible();
    await gesture(row, 90);
    await expect(sheet).toHaveAccessibleName("Edit expense");
    await sheet.getByRole("button", { name: "Cancel" }).tap();
    await expect(sheet).toBeHidden();
    await gesture(row, 0);
    await expect(sheet.getByLabel("Note")).toHaveValue("Train");
    await sheet.getByRole("button", { name: "Cancel" }).tap();
    await expect(sheet).toBeHidden();
    await gesture(row, -90);
    await expect(sheet).toBeHidden();
    await page.getByRole("button", { name: "Delete" }).tap();
    await expect(row).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).tap();
    await expect(row).toBeVisible();
});

test("the keypad fits above the save button on a short phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/tests/browser/#/add-expense");
    const sheet = page.getByRole("dialog");
    const pad = sheet.getByRole("group", { name: "Number pad" });
    await expect(pad.getByRole("button")).toHaveCount(12);
    await expect(pad).toBeInViewport({ ratio: 1 });
    const submit = sheet.getByRole("button", { name: "Add expense" });
    await expect(submit).toBeInViewport({ ratio: 1 });
    const padBox = await pad.boundingBox();
    const submitBox = await submit.boundingBox();
    expect(padBox!.y + padBox!.height).toBeLessThanOrEqual(submitBox!.y);
    for (const key of ["1", "Decimal point", "0", "1"]) {
        await pad.getByRole("button", { name: key, exact: true }).tap();
    }
    await expect(sheet.getByLabel("Amount")).toHaveValue("1.01");
    await submit.tap();
    await expect(page.locator(".spent")).toHaveText("1.01");
});
