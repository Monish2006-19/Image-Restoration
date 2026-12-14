import { expect, test } from "@playwright/test";

test("decodes generated image formats and applies JPEG EXIF orientation", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4174/");
  const result = await page.evaluate(async () => {
    const decoderUrl = new URL("/src/lib/decoding/index.ts", location.href)
      .href;
    const decoder = await import(/* @vite-ignore */ decoderUrl);
    const decodeImage = decoder.decodeImage as (
      image: Blob,
      options?: { workingMegapixels?: number },
    ) => Promise<{
      imageData: ImageData;
      originalWidth: number;
      originalHeight: number;
      workingWidth: number;
      workingHeight: number;
      wasDownscaled: boolean;
    }>;
    const extractMetadata = decoder.extractMetadata as (
      image: Blob,
    ) => Promise<{
      width: number;
      height: number;
      orientation: number;
      mime: string;
      wasDownscaled: boolean;
    }>;
    const canvas = document.createElement("canvas");
    canvas.width = 3;
    canvas.height = 2;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("A 2D context is required to generate image fixtures.");
    }
    context.fillStyle = "#b02040";
    context.fillRect(0, 0, canvas.width, canvas.height);

    const fixtures = new Map<string, Blob>();
    for (const mime of ["image/jpeg", "image/png", "image/webp"]) {
      const encoded = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error(`${mime} encoding failed`)),
          mime,
          0.9,
        );
      });
      if (encoded.type !== mime) {
        throw new Error(`This browser did not encode ${mime}.`);
      }
      fixtures.set(mime, encoded);
    }

    const jpeg = fixtures.get("image/jpeg");
    if (!jpeg) {
      throw new Error("JPEG fixture was not generated.");
    }
    const exifPrefix = new TextEncoder().encode("Exif\u0000\u0000");
    const tiff = Uint8Array.from([
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01,
      0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00,
    ]);
    const jpegBytes = new Uint8Array(await jpeg.arrayBuffer());
    const makeOrientedJpeg = (orientation: number): Blob => {
      tiff[18] = orientation;
      const payload = new Uint8Array(exifPrefix.length + tiff.length);
      payload.set(exifPrefix);
      payload.set(tiff, exifPrefix.length);
      const segmentLength = payload.length + 2;
      const app1 = new Uint8Array(payload.length + 4);
      app1.set([
        0xff,
        0xe1,
        (segmentLength >> 8) & 0xff,
        segmentLength & 0xff,
      ]);
      app1.set(payload, 4);
      const orientedBytes = new Uint8Array(jpegBytes.length + app1.length);
      orientedBytes.set(jpegBytes.subarray(0, 2));
      orientedBytes.set(app1, 2);
      orientedBytes.set(jpegBytes.subarray(2), 2 + app1.length);
      return new Blob([orientedBytes], { type: "image/jpeg" });
    };
    const orientedJpeg = makeOrientedJpeg(6);

    const decoded = [];
    for (const [mime, fixture] of fixtures) {
      const image = mime === "image/jpeg" ? orientedJpeg : fixture;
      const output = await decodeImage(image);
      decoded.push({
        mime,
        originalWidth: output.originalWidth,
        originalHeight: output.originalHeight,
        workingWidth: output.workingWidth,
        workingHeight: output.workingHeight,
        pixelBytes: output.imageData.data.length,
      });
    }
    const orientationResults = [];
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const output = await decodeImage(makeOrientedJpeg(orientation));
      orientationResults.push({
        orientation,
        width: output.originalWidth,
        height: output.originalHeight,
      });
    }
    const png = fixtures.get("image/png");
    if (!png) {
      throw new Error("PNG fixture was not generated.");
    }
    const resized = await decodeImage(png, { workingMegapixels: 0.000002 });
    const metadata = await extractMetadata(orientedJpeg);
    return {
      decoded,
      orientationResults,
      resized: {
        workingWidth: resized.workingWidth,
        workingHeight: resized.workingHeight,
        wasDownscaled: resized.wasDownscaled,
      },
      metadata,
    };
  });

  expect(result.decoded).toEqual([
    {
      mime: "image/jpeg",
      originalWidth: 2,
      originalHeight: 3,
      workingWidth: 2,
      workingHeight: 3,
      pixelBytes: 24,
    },
    {
      mime: "image/png",
      originalWidth: 3,
      originalHeight: 2,
      workingWidth: 3,
      workingHeight: 2,
      pixelBytes: 24,
    },
    {
      mime: "image/webp",
      originalWidth: 3,
      originalHeight: 2,
      workingWidth: 3,
      workingHeight: 2,
      pixelBytes: 24,
    },
  ]);
  expect(result.orientationResults).toEqual([
    { orientation: 1, width: 3, height: 2 },
    { orientation: 2, width: 3, height: 2 },
    { orientation: 3, width: 3, height: 2 },
    { orientation: 4, width: 3, height: 2 },
    { orientation: 5, width: 2, height: 3 },
    { orientation: 6, width: 2, height: 3 },
    { orientation: 7, width: 2, height: 3 },
    { orientation: 8, width: 2, height: 3 },
  ]);
  expect(result.metadata).toMatchObject({
    width: 2,
    height: 3,
    orientation: 6,
    mime: "image/jpeg",
    wasDownscaled: false,
  });
  expect(result.resized).toEqual({
    workingWidth: 1,
    workingHeight: 1,
    wasDownscaled: true,
  });
});
