import { expect, test } from "@playwright/test";

test("playground saves and renames nested entries and reorders the tree and tabs", async ({ page }) => {
  await page.goto("/playground");
  const ide = page.locator('[data-jul-editor-plugin="code-workspace-ide"]').first();
  await ide.locator("[data-jul-editor-code-preview]").click();
  await ide.getByRole("button", { name: "New folder", exact: true }).click();
  await ide.getByRole("textbox", { name: "New folder name" }).fill("assets");
  await ide.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(ide.getByRole("button", { name: "assets", exact: true })).toBeVisible();
  await ide.getByRole("button", { name: "New folder in assets", exact: true }).click();
  await ide.getByRole("textbox", { name: "New folder name" }).fill("icons");
  await ide.getByRole("textbox", { name: "New folder name" }).press("Enter");
  await ide.getByRole("button", { name: "New file in assets/icons", exact: true }).click();
  await ide.getByRole("textbox", { name: "New file name" }).fill("logo.ts");
  await ide.getByRole("textbox", { name: "New file name" }).press("Enter");
  await expect(ide.getByRole("tab", { name: "assets/icons/logo.ts", exact: true })).toHaveAttribute("aria-selected", "true");
  await ide.getByRole("textbox", { name: "Code", exact: true }).fill("export const logo = 1;");
  await ide.getByRole("button", { name: "assets/icons/logo.ts", exact: true }).dblclick();
  await ide.getByRole("textbox", { name: "Rename assets/icons/logo.ts", exact: true }).fill("icon.tsx");
  await ide.getByRole("textbox", { name: "Rename assets/icons/logo.ts", exact: true }).press("Enter");
  await expect(ide.getByRole("tab", { name: "assets/icons/icon.tsx", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(ide.getByRole("textbox", { name: "Code", exact: true })).toHaveValue("export const logo = 1;");

  await ide.getByRole("button", { name: "assets", exact: true }).click();
  await ide.getByRole("button", { name: "Move assets down", exact: true }).click();
  await ide.getByRole("button", { name: "Move assets up", exact: true }).click();
  const rootOrder = () => ide.locator('aside > ul > li > [data-jul-editor-tree-entry]').evaluateAll((els) => els.map((el) => el.getAttribute("data-jul-editor-tree-entry")));
  expect((await rootOrder()).slice(0, 2)).toEqual(["assets", "src"]);

  await ide.getByRole("button", { name: "src/theme.css", exact: true }).click();
  await expect(ide.getByRole("button", { name: "New file", exact: true })).toBeVisible();
  const tabOrder = () => ide.getByRole("tab").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  await ide.getByRole("tab", { name: "src/theme.css", exact: true }).dragTo(ide.getByRole("tab", { name: "src/Button.tsx", exact: true }));
  expect((await tabOrder())[0]).toBe("src/theme.css");
  await expect(ide.getByRole("tab", { name: "src/theme.css", exact: true })).toHaveAttribute("aria-selected", "true");

  await ide.getByRole("button", { name: "src/theme.css", exact: true }).dragTo(ide.getByRole("button", { name: "assets/icons", exact: true }));
  await expect(ide.getByRole("button", { name: "assets/icons/theme.css", exact: true })).toBeVisible();
  await ide.getByRole("button", { name: "assets/icons/theme.css", exact: true }).dragTo(ide.getByRole("button", { name: "assets/icons/icon.tsx", exact: true }));
  const iconOrder = () => ide.locator('[data-jul-editor-tree-entry^="assets/icons/"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-jul-editor-tree-entry")));
  expect(await iconOrder()).toEqual(["assets/icons/icon.tsx", "assets/icons/theme.css"]);

  await page.getByRole("tab", { name: "Markdown", exact: true }).click();
  await page.getByRole("tab", { name: "Editor", exact: true }).click();
  expect((await rootOrder()).slice(0, 2)).toEqual(["assets", "src"]);
  expect(await iconOrder()).toEqual(["assets/icons/icon.tsx", "assets/icons/theme.css"]);
});
