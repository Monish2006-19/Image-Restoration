import { expect, test } from "@playwright/test";

test("raises the JPEG compression estimate as re-encode quality drops", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4174/");
  const scores = await page.evaluate(async () => {
    const width = 256;
    const height = 256;
    const source = document.createElement("canvas");
    source.width = width;
    source.height = height;
    const context = source.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("A 2D context is required for JPEG fixtures.");
    }

    const pixels = context.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const band = Math.floor(x / 32) % 2 === 0 ? 1 : 0;
        const grain = ((x * 17 + y * 31) % 19) / 19;
        const value = (band ? 0.68 : 0.26) + grain * 0.08;
        pixels.data[offset] = Math.round(value * 255);
        pixels.data[offset + 1] = Math.round(value * 255);
        pixels.data[offset + 2] = Math.round(value * 255);
        pixels.data[offset + 3] = 255;
      }
    }
    context.putImageData(pixels, 0, 0);

    const moduleUrl = new URL("/src/lib/detection/index.ts", location.href)
      .href;
    const module = await import(/* @vite-ignore */ moduleUrl);
    const detectCompression = module.detectCompression as (
      image: { data: Uint8ClampedArray; width: number; height: number },
      sourceFormat: string,
    ) => { score: number };
    const qualities = [1, 0.75, 0.5, 0.25, 0.08];
    const results: number[] = [];

    for (const quality of qualities) {
      const jpeg = await new Promise<Blob>((resolve, reject) => {
        source.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error("The JPEG fixture could not be encoded."));
            }
          },
          "image/jpeg",
          quality,
        );
      });
      const bitmap = await createImageBitmap(jpeg);
      const decoded = document.createElement("canvas");
      decoded.width = bitmap.width;
      decoded.height = bitmap.height;
      const decodedContext = decoded.getContext("2d", {
        willReadFrequently: true,
      });
      if (!decodedContext) {
        bitmap.close();
        throw new Error("A 2D context is required to decode JPEG fixtures.");
      }
      decodedContext.drawImage(bitmap, 0, 0);
      bitmap.close();
      const imageData = decodedContext.getImageData(
        0,
        0,
        decoded.width,
        decoded.height,
      );
      results.push(
        detectCompression(
          {
            data: imageData.data,
            width: imageData.width,
            height: imageData.height,
          },
          "jpeg",
        ).score,
      );
    }
    return results;
  });

  expect(scores).toHaveLength(5);
  for (let index = 1; index < scores.length; index += 1) {
    expect(scores[index]).toBeGreaterThanOrEqual(scores[index - 1] ?? 0);
  }
  expect(scores[scores.length - 1]).toBeGreaterThan(scores[0] ?? 0);
});
