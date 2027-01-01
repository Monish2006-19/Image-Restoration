import { expect, test } from "@playwright/test";

test("selects a local image, runs the restoration worker, and downloads a new PNG", async ({
  page,
}) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin !== "http://127.0.0.1:4173"
    ) {
      externalRequests.push(request.url());
    }
  });

  await page.goto("/");
  const imageDataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas is unavailable in the test browser.");
    }

    const pixels = context.createImageData(32, 32);
    for (let pixel = 0; pixel < 32 * 32; pixel += 1) {
      const value = pixel % 32 < 16 ? 160 : 255;
      const offset = pixel * 4;
      pixels.data[offset] = value;
      pixels.data[offset + 1] = value;
      pixels.data[offset + 2] = value;
      pixels.data[offset + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  });
  const base64 = imageDataUrl.split(",")[1];
  if (!base64) {
    throw new Error("The browser did not create the PNG test fixture.");
  }
  await page.locator("#image-file").setInputFiles({
    name: "local-fixture.png",
    mimeType: "image/png",
    buffer: Buffer.from(base64, "base64"),
  });

  await expect(page.getByTestId("workflow-status")).toContainText(
    "ready for local restoration",
  );
  await page.getByLabel("Denoising (classical fallback)").uncheck();
  await page.getByLabel("Contrast enhancement (CLAHE)").uncheck();
  await page.getByLabel("Sharpening (unsharp mask)").uncheck();
  await page.getByRole("button", { name: "Restore image" }).click();
  await expect(page.getByTestId("workflow-status")).toContainText(
    "Restoration is complete",
    { timeout: 30_000 },
  );

  const originalPreview = page.getByAltText(
    "Original image: local-fixture.png",
  );
  const resultPreview = page.getByAltText("Restored image preview");
  await expect(originalPreview).toBeVisible();
  await expect(resultPreview).toBeVisible();
  await expect(page.getByText("gamma:", { exact: false })).toBeVisible();
  await expect(page.getByText(/AI model is installed/)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download restored PNG" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("local-fixture-restored.png");
  expect(externalRequests).toEqual([]);
});
