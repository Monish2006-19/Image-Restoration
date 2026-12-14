import { expect, test } from "@playwright/test";

test("home page loads", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Intelligent Image Restoration" }),
  ).toBeVisible();
});

test("built preview is cross-origin isolated", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(response?.headers()["cross-origin-embedder-policy"]).toBe(
    "require-corp",
  );
  await expect
    .poll(() => page.evaluate(() => globalThis.crossOriginIsolated))
    .toBe(true);
});

test("settings explains detected browser capabilities", async ({ page }) => {
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Browser capabilities" }),
  ).toBeVisible();
  await expect(page.getByText("WebAssembly", { exact: true })).toBeVisible();
  await expect(page.getByText("Image resizing", { exact: true })).toBeVisible();
});
