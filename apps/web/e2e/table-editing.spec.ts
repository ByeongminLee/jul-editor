import { expect, test } from "@playwright/test";

test("merged and split cells retain individual column widths", async ({ page }) => {
  await page.goto("/playground");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  await page.locator(".unified-source-view textarea").fill(JSON.stringify({ version: 1, blocks: [
    { id: "table", type: "table", props: {}, children: [
      { id: "row", type: "tableRow", props: { height: 40 }, children: [{ id: "cell", type: "tableCell", props: { colspan: 2, rowspan: 2 }, content: [{ type: "text", text: "merged" }] }] },
      { id: "row2", type: "tableRow", props: { height: 100 }, children: [] },
      { id: "row3", type: "tableRow", props: {}, children: [
        { id: "a", type: "tableCell", props: { width: 120 }, content: [] }, { id: "b", type: "tableCell", props: { width: 240 }, content: [] },
      ] },
    ] },
  ] }));
  await page.getByRole("button", { name: "Apply source to document" }).click();
  await page.getByRole("tab", { name: "Editor", exact: true }).click();
  const cells = page.locator('[data-type="tableCell"]');
  await expect.poll(async () => (await cells.first().boundingBox())!.width).toBe(360);
  await cells.first().click();
  const merged = (await cells.first().boundingBox())!;
  await page.mouse.move(merged.x + 30, merged.y + merged.height - 2);
  await page.mouse.down();
  await page.mouse.move(merged.x + 30, merged.y + merged.height + 18, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await cells.first().boundingBox())!.height).toBe(160);
  await page.getByRole("button", { name: "Split cell", exact: true }).click();
  await expect(cells).toHaveCount(6);
  expect((await cells.nth(0).boundingBox())!.width).toBe(120);
  expect((await cells.nth(1).boundingBox())!.width).toBe(240);
});

test("playground edits table structure and resizes columns and rows with undo", async ({ page }) => {
  await page.goto("/playground", { waitUntil: "networkidle" }); // the chart above loads late and moves the table
  const table = page.locator('[data-type="table"]').first();
  const cell = table.locator('[data-type="tableCell"]').first();
  await cell.click();
  await page.getByRole("button", { name: "Add row below", exact: true }).click();
  await expect(table.locator('[data-type="tableRow"]')).toHaveCount(4);
  await page.getByRole("button", { name: "Add column after", exact: true }).click();
  await expect(table.locator('[data-type="tableCell"]')).toHaveCount(12);
  await page.getByRole("button", { name: "Delete column", exact: true }).click();
  await expect(table.locator('[data-type="tableCell"]')).toHaveCount(8);
  await page.getByRole("button", { name: "Delete row", exact: true }).click();
  await expect(table.locator('[data-type="tableRow"]')).toHaveCount(3);

  await cell.click();
  const before = (await cell.boundingBox())!;
  await page.mouse.move(before.x + before.width - 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width + 58, before.y + before.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await cell.boundingBox())!.width).toBeGreaterThan(before.width + 45);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Math.abs((await cell.boundingBox())!.width - before.width)).toBeLessThan(2);

  await cell.scrollIntoViewIfNeeded();
  const row = (await cell.boundingBox())!;
  await page.mouse.move(row.x + row.width / 2, row.y + row.height - 2);
  await page.mouse.down();
  await page.mouse.move(row.x + row.width / 2, row.y + row.height + 38, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await cell.boundingBox())!.height).toBeGreaterThan(row.height + 30);
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  await page.getByRole("tab", { name: "Editor", exact: true }).click();
  await expect.poll(async () => (await cell.boundingBox())!.height).toBeGreaterThan(row.height + 30);
});

test("typing in a cell preserves the existing grid layout", async ({ page }) => {
  await page.goto("/playground");
  const table = page.locator('[data-type="table"]').first();
  const cell = table.locator('[data-type="tableCell"] [data-jul-editor-content]').first();
  await cell.click();
  const observer = await table.evaluateHandle((element) => {
    const mutations = { count: 0 };
    new MutationObserver((records) => { mutations.count += records.length; })
      .observe(element, { attributes: true, attributeFilter: ["style"] });
    return mutations;
  });
  await page.keyboard.type("new text");
  await expect(cell).toContainText("new text");
  expect(await observer.evaluate((mutations) => mutations.count)).toBe(0);
});
