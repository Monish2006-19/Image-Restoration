import { createDeflate } from "node:zlib";
import { expect, test } from "@playwright/test";

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 0xff] ?? 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const checksumInput = Buffer.concat([typeBytes, data]);
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  typeBytes.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(checksumInput), 8 + data.length);
  return result;
}

async function createSolidPng(width: number, height: number): Promise<Buffer> {
  const compressor = createDeflate({ level: 1 });
  const compressedChunks: Buffer[] = [];
  compressor.on("data", (chunk: Buffer) => compressedChunks.push(chunk));

  const compressed = new Promise<Buffer>((resolve, reject) => {
    compressor.on("error", reject);
    compressor.on("end", () => resolve(Buffer.concat(compressedChunks)));
  });

  const row = Buffer.alloc(1 + width * 4);
  for (let x = 0; x < width; x += 1) {
    const offset = 1 + x * 4;
    row[offset] = 32;
    row[offset + 1] = 64;
    row[offset + 2] = 96;
    row[offset + 3] = 255;
  }

  let rowIndex = 0;
  const writeRows = () => {
    while (rowIndex < height) {
      rowIndex += 1;
      if (!compressor.write(row)) {
        compressor.once("drain", writeRows);
        return;
      }
    }
    compressor.end();
  };
  writeRows();

  const imageData = await compressed;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", imageData),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function decodePageImage(
  page: import("@playwright/test").Page,
  fixture: Buffer,
  mode: "analysis" | "downscale",
) {
  return page.evaluate(
    async ({ base64, decodeMode }) => {
      const source = new URL("/src/lib/decoding/index.ts", location.href).href;
      const decoder = await import(/* @vite-ignore */ source);
      const decodeImage = decoder.decodeImage as (
        image: Blob,
        options?: { maxMegapixels?: number },
      ) => Promise<{
        imageData: ImageData;
        originalWidth: number;
        originalHeight: number;
        workingWidth: number;
        workingHeight: number;
        wasDownscaled: boolean;
      }>;
      const makeAnalysisImage = decoder.makeAnalysisImage as (
        image: ImageData,
        maxSide?: number,
      ) => ImageData;
      const bytes = Uint8Array.from(atob(base64), (character) =>
        character.charCodeAt(0),
      );
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const decoded = await decodeImage(
        blob,
        decodeMode === "downscale" ? { maxMegapixels: 48 } : undefined,
      );
      const result = {
        originalWidth: decoded.originalWidth,
        originalHeight: decoded.originalHeight,
        workingWidth: decoded.workingWidth,
        workingHeight: decoded.workingHeight,
        wasDownscaled: decoded.wasDownscaled,
        pixelBytes: decoded.imageData.data.byteLength,
      };

      if (decodeMode === "analysis") {
        const analysis = makeAnalysisImage(decoded.imageData);
        return {
          ...result,
          analysisWidth: analysis.width,
          analysisHeight: analysis.height,
          analysisBytes: analysis.data.byteLength,
        };
      }

      return result;
    },
    { base64: fixture.toString("base64"), decodeMode: mode },
  );
}

test("24 MP image decodes and produces a bounded analysis copy", async ({
  page,
}, testInfo) => {
  // Firefox high-resolution memory remains unverified; revisit at M8.
  test.skip(
    testInfo.project.name === "firefox",
    "High-resolution memory gate runs in Chromium and WebKit.",
  );
  test.setTimeout(180_000);

  const fixture = await createSolidPng(6000, 4000);
  await page.goto("http://127.0.0.1:4174/");
  const result = await decodePageImage(page, fixture, "analysis");

  expect(result).toMatchObject({
    originalWidth: 6000,
    originalHeight: 4000,
    workingWidth: 6000,
    workingHeight: 4000,
    wasDownscaled: false,
    pixelBytes: 6000 * 4000 * 4,
    analysisWidth: 1024,
  });
  expect("analysisHeight" in result).toBe(true);
  if ("analysisHeight" in result) {
    expect(result.analysisHeight).toBeLessThanOrEqual(1024);
  }
});

test("30 MP image is downscaled below the 24 MP working cap", async ({
  page,
}, testInfo) => {
  // Firefox high-resolution memory remains unverified; revisit at M8.
  test.skip(
    testInfo.project.name === "firefox",
    "High-resolution memory gate runs in Chromium and WebKit.",
  );
  test.setTimeout(180_000);

  const fixture = await createSolidPng(6000, 5000);
  await page.goto("http://127.0.0.1:4174/");
  const result = await decodePageImage(page, fixture, "downscale");
  const workingPixels = result.workingWidth * result.workingHeight;

  expect(result).toMatchObject({
    originalWidth: 6000,
    originalHeight: 5000,
    wasDownscaled: true,
  });
  expect(workingPixels).toBeLessThanOrEqual(24_000_000);
  expect(workingPixels).toBeGreaterThan(0);
});
