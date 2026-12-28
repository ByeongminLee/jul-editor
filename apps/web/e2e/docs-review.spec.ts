import { expect, test } from "@playwright/test";

test("collaboration guide synchronizes independent editors and preserves the draft across language changes", async ({ page }) => {
  await page.goto("/docs/plugins/collaboration");
  const demo = page.locator(".docs-collaboration");
  await expect(demo.getByRole("status").filter({ hasText: "Online" })).toHaveCount(2);
  const first = demo.getByRole("region", { name: "Mina" });
  const second = demo.getByRole("region", { name: "Jun" });
  await first.locator("[data-jul-editor-content]").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Shared edit.");
  await expect(second.locator("[data-jul-editor-content]")).toContainText("Shared edit.");
  await page.getByRole("button", { name: "한국어" }).click();
  await expect(demo.getByRole("status").filter({ hasText: "접속 중" })).toHaveCount(2);
  await expect(first.locator("[data-jul-editor-content]")).toContainText("Shared edit.");
  await expect(second.locator("[data-jul-editor-content]")).toContainText("Shared edit.");
});

test("comments guide posts an anchored thread from the selection", async ({ page }) => {
  await page.goto("/docs/plugins/comments");
  const demo = page.locator(".docs-comment-example");
  await demo.locator("[data-jul-editor-content]").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await demo.getByRole("button", { name: "Add comment" }).click();
  await demo.getByPlaceholder("Write a comment").fill("Please confirm the date.");
  await demo.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(demo.getByText("Please confirm the date.")).toBeVisible();
  await demo.getByRole("button", { name: "Resolve", exact: true }).click();
  await demo.getByRole("tab", { name: "Resolved", exact: true }).click();
  await expect(demo.getByText("Please confirm the date.")).toBeVisible();
});
