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

test("createImageBitmap applies generated JPEG EXIF orientation", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 60;
    canvas.height = 90;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("A 2D context is required to generate the JPEG fixture.");
    }
    const palette = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [255, 255, 0],
      [0, 255, 255],
      [255, 0, 255],
    ];
    for (let index = 0; index < palette.length; index += 1) {
      const color = palette[index];
      if (!color) {
        throw new Error("Missing generated JPEG palette color.");
      }
      const [red, green, blue] = color;
      if (red === undefined || green === undefined || blue === undefined) {
        throw new Error("Generated JPEG palette color is incomplete.");
      }
      context.fillStyle = `rgb(${red} ${green} ${blue})`;
      context.fillRect((index % 2) * 30, Math.floor(index / 2) * 30, 30, 30);
    }

    const encoded = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("JPEG encoding failed.")),
        "image/jpeg",
        1,
      );
    });
    const tiff = Uint8Array.from([
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01,
      0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00,
    ]);
    const jpeg = new Uint8Array(await encoded.arrayBuffer());
    const expectedMatrices = [
      [[0, 1], [2, 3], [4, 5]],
      [[1, 0], [3, 2], [5, 4]],
      [[5, 4], [3, 2], [1, 0]],
      [[4, 5], [2, 3], [0, 1]],
      [[0, 2, 4], [1, 3, 5]],
      [[4, 2, 0], [5, 3, 1]],
      [[5, 3, 1], [4, 2, 0]],
      [[1, 3, 5], [0, 2, 4]],
    ];
    const results = [];

    for (let orientation = 1; orientation <= 8; orientation += 1) {
      tiff[18] = orientation;
      const exif = new TextEncoder().encode("Exif\u0000\u0000");
      const payload = new Uint8Array(exif.length + tiff.length);
      payload.set(exif);
      payload.set(tiff, exif.length);
      const segmentLength = payload.length + 2;
      const app1 = new Uint8Array(payload.length + 4);
      app1.set([
        0xff,
        0xe1,
        (segmentLength >> 8) & 0xff,
        segmentLength & 0xff,
      ]);
      app1.set(payload, 4);
      const withExif = new Uint8Array(jpeg.length + app1.length);
      withExif.set(jpeg.subarray(0, 2));
      withExif.set(app1, 2);
      withExif.set(jpeg.subarray(2), 2 + app1.length);

      const bitmap = await createImageBitmap(
        new Blob([withExif], { type: "image/jpeg" }),
        { imageOrientation: "from-image" },
      );
      const width = bitmap.width;
      const height = bitmap.height;
      const output = document.createElement("canvas");
      output.width = width;
      output.height = height;
      const outputContext = output.getContext("2d");
      if (!outputContext) {
        bitmap.close();
        throw new Error("A 2D context is required to inspect orientation.");
      }
      outputContext.drawImage(bitmap, 0, 0);
      const actual = [];
      for (let y = 0; y < height / 30; y += 1) {
        const row = [];
        for (let x = 0; x < width / 30; x += 1) {
          const pixel = outputContext.getImageData(
            x * 30 + 15,
            y * 30 + 15,
            1,
            1,
          ).data;
          const [pixelRed, pixelGreen, pixelBlue] = pixel;
          if (
            pixelRed === undefined ||
            pixelGreen === undefined ||
            pixelBlue === undefined
          ) {
            throw new Error("Generated JPEG sample pixel is incomplete.");
          }
          let closest = 0;
          let closestDistance = Number.POSITIVE_INFINITY;
          for (let colorIndex = 0; colorIndex < palette.length; colorIndex += 1) {
            const color = palette[colorIndex];
            if (!color) {
              continue;
            }
            const [red, green, blue] = color;
            if (red === undefined || green === undefined || blue === undefined) {
              continue;
            }
            const distance =
              (pixelRed - red) ** 2 +
              (pixelGreen - green) ** 2 +
              (pixelBlue - blue) ** 2;
            if (distance < closestDistance) {
              closest = colorIndex;
              closestDistance = distance;
            }
          }
          row.push(closest);
        }
        actual.push(row);
      }
      bitmap.close();
      results.push({
        orientation,
        width,
        height,
        actual,
        expected: expectedMatrices[orientation - 1],
      });
    }
    return results;
  });

  for (const orientationResult of result) {
    expect(
      orientationResult.actual,
      `EXIF orientation ${orientationResult.orientation}`,
    ).toEqual(
      orientationResult.expected,
    );
    expect(orientationResult.width).toBe(
      orientationResult.orientation >= 5 ? 90 : 60,
    );
    expect(orientationResult.height).toBe(
      orientationResult.orientation >= 5 ? 60 : 90,
    );
  }
});

test("generates and decodes JPEG, PNG, and WebP fixtures", async ({ page }) => {
  await page.goto("/");
  const decoded = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 3;
    canvas.height = 2;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("A 2D context is required to generate image fixtures.");
    }
    context.fillStyle = "#b02040";
    context.fillRect(0, 0, canvas.width, canvas.height);

    const results: Array<{ mime: string; width: number; height: number }> = [];
    for (const mime of ["image/jpeg", "image/png", "image/webp"]) {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (encoded) =>
            encoded
              ? resolve(encoded)
              : reject(new Error(`${mime} fixture encoding failed.`)),
          mime,
          0.9,
        );
      });
      if (blob.type !== mime) {
        throw new Error(`This browser did not encode ${mime}.`);
      }

      const bitmap = await createImageBitmap(blob);
      results.push({ mime, width: bitmap.width, height: bitmap.height });
      bitmap.close();
    }
    return results;
  });

  expect(decoded).toEqual([
    { mime: "image/jpeg", width: 3, height: 2 },
    { mime: "image/png", width: 3, height: 2 },
    { mime: "image/webp", width: 3, height: 2 },
  ]);
});
