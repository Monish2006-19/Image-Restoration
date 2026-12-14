import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeImage,
  extractMetadata,
  ImageValidationError,
  makeAnalysisImage,
  validateFile,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_MEGAPIXELS,
  DEFAULT_WORKING_MEGAPIXELS,
} from "../../src/lib/decoding";

function jpegSegment(marker: number, data: number[]): number[] {
  const length = data.length + 2;
  return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...data];
}

function makeJpegHeader(
  width: number,
  height: number,
  orientation = 1,
): Uint8Array {
  const tiff = [
    0x49,
    0x49,
    0x2a,
    0x00,
    0x08,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    0x12,
    0x01,
    0x03,
    0x00,
    0x01,
    0x00,
    0x00,
    0x00,
    orientation,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ];
  return makeJpegWithExifTiff(width, height, tiff);
}

function makeJpegWithExifTiff(
  width: number,
  height: number,
  tiff: number[],
): Uint8Array {
  const exif = jpegSegment(0xe1, [
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff,
  ]);
  const frame = jpegSegment(0xc0, [
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
  ]);
  return Uint8Array.from([0xff, 0xd8, ...exif, ...frame, 0xff, 0xda]);
}

function makePngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

function makeWebpHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(bytes.buffer).setUint32(4, 22, true);
  bytes.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8);
  new DataView(bytes.buffer).setUint32(16, 10, true);
  bytes[24] = (width - 1) & 0xff;
  bytes[25] = ((width - 1) >> 8) & 0xff;
  bytes[26] = ((width - 1) >> 16) & 0xff;
  bytes[27] = (height - 1) & 0xff;
  bytes[28] = ((height - 1) >> 8) & 0xff;
  bytes[29] = ((height - 1) >> 16) & 0xff;
  return bytes;
}

function webpChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(8 + data.length + (data.length % 2));
  chunk.set(
    Array.from(type, (character) => character.charCodeAt(0)),
    0,
  );
  new DataView(chunk.buffer).setUint32(4, data.length, true);
  chunk.set(data, 8);
  return chunk;
}

function concatenate(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function file(
  bytes: Uint8Array,
  name = "fixture.bin",
  type = "application/octet-stream",
): File {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new File([buffer], name, { type });
}

function installImageDataMock(): void {
  class MockImageData {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;

    constructor(
      dataOrWidth: Uint8ClampedArray | number,
      widthOrHeight: number,
      height?: number,
    ) {
      if (typeof dataOrWidth === "number") {
        this.width = dataOrWidth;
        this.height = widthOrHeight;
        this.data = new Uint8ClampedArray(this.width * this.height * 4);
      } else {
        this.data = dataOrWidth;
        this.width = widthOrHeight;
        this.height = height ?? 0;
      }
    }
  }
  vi.stubGlobal("ImageData", MockImageData);
}

function testImageData(
  width: number,
  height: number,
  values: number[],
): ImageData {
  return {
    width,
    height,
    data: new Uint8ClampedArray(values),
  } as ImageData;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateFile", () => {
  it("uses the documented default file and pixel limits", () => {
    expect(DEFAULT_MAX_BYTES).toBe(15 * 1024 * 1024);
    expect(DEFAULT_MAX_MEGAPIXELS).toBe(48);
    expect(DEFAULT_WORKING_MEGAPIXELS).toBe(24);
  });

  it("recognizes JPEG, PNG, and WebP from generated header bytes", async () => {
    const fixtures = [
      [makeJpegHeader(12, 8), "image/jpeg"],
      [makePngHeader(12, 8), "image/png"],
      [makeWebpHeader(12, 8), "image/webp"],
    ] as const;

    for (const [bytes, mime] of fixtures) {
      await expect(validateFile(file(bytes))).resolves.toMatchObject({
        mime,
        width: 12,
        height: 8,
      });
    }
  });

  it("ignores filename and declared MIME type", async () => {
    const renamed = file(makePngHeader(3, 2), "photo.txt", "text/plain");
    await expect(validateFile(renamed)).resolves.toMatchObject({
      mime: "image/png",
      width: 3,
      height: 2,
    });
  });

  it("rejects SVG, zero-byte, truncated, and unsupported files with typed codes", async () => {
    const cases: Array<[File, string]> = [
      [
        file(new TextEncoder().encode("<svg></svg>"), "vector.svg"),
        "UNSUPPORTED_FORMAT",
      ],
      [file(new Uint8Array(), "empty.png"), "EMPTY_FILE"],
      [file(Uint8Array.of(0xff, 0xd8), "truncated.jpg"), "TRUNCATED_FILE"],
      [file(Uint8Array.of(1, 2, 3), "other.bin"), "UNSUPPORTED_FORMAT"],
    ];

    for (const [candidate, code] of cases) {
      await expect(validateFile(candidate)).rejects.toMatchObject({
        name: "ImageValidationError",
        code,
      });
    }
  });

  it("rejects a valid header followed by junk during full decode", async () => {
    const candidate = file(
      Uint8Array.from([...makePngHeader(2, 2), 0xde, 0xad, 0xbe, 0xef]),
    );
    await expect(validateFile(candidate)).resolves.toMatchObject({
      mime: "image/png",
    });
    const createBitmap = vi
      .fn()
      .mockRejectedValue(new Error("corrupt PNG body"));
    vi.stubGlobal("createImageBitmap", createBitmap);
    await expect(decodeImage(candidate)).rejects.toMatchObject({
      name: "ImageValidationError",
      code: "DECODE_FAILED",
    });
    expect(createBitmap).toHaveBeenCalledOnce();
  });

  it("enforces byte and megapixel limits before decoding", async () => {
    const tooManyPixels = file(makePngHeader(60_000, 60_000));
    await expect(validateFile(tooManyPixels)).rejects.toMatchObject({
      code: "IMAGE_TOO_LARGE",
    });
    const createBitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", createBitmap);
    await expect(decodeImage(tooManyPixels)).rejects.toMatchObject({
      code: "IMAGE_TOO_LARGE",
    });
    expect(createBitmap).not.toHaveBeenCalled();
    await expect(
      validateFile(file(makePngHeader(2, 2)), { maxBytes: 16 }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    await expect(
      validateFile(file(makePngHeader(2, 2)), { maxMegapixels: 0.000003 }),
    ).rejects.toMatchObject({ code: "IMAGE_TOO_LARGE" });
    const defaultOversize = new Blob([new Uint8Array(DEFAULT_MAX_BYTES + 1)]);
    await expect(validateFile(defaultOversize)).rejects.toMatchObject({
      code: "FILE_TOO_LARGE",
    });
  });

  it("parses EXIF orientation and returns display-oriented metadata", async () => {
    const image = file(makeJpegHeader(2, 3, 6), "oriented.jpg");
    await expect(validateFile(image)).resolves.toMatchObject({
      width: 2,
      height: 3,
      orientation: 6,
    });
    await expect(extractMetadata(image)).resolves.toMatchObject({
      width: 3,
      height: 2,
      size: image.size,
      mime: "image/jpeg",
      orientation: 6,
      wasDownscaled: false,
    });
  });

  it("handles truncated, invalid-offset, and cyclic EXIF safely", async () => {
    const truncated = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00];
    const invalidOffset = [
      0x49, 0x49, 0x2a, 0x00, 0xff, 0xff, 0xff, 0xff, 0x01, 0x00,
    ];
    const cyclicIfd = [
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01,
      0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x08, 0x00,
      0x00, 0x00,
    ];

    await expect(
      validateFile(file(makeJpegWithExifTiff(4, 3, truncated))),
    ).resolves.toMatchObject({ orientation: 1 });
    await expect(
      validateFile(file(makeJpegWithExifTiff(4, 3, invalidOffset))),
    ).resolves.toMatchObject({ orientation: 1 });
    await expect(
      validateFile(file(makeJpegWithExifTiff(4, 3, cyclicIfd))),
    ).resolves.toMatchObject({ orientation: 6 });
  });

  it("reports when metadata dimensions exceed the working-image cap", async () => {
    await expect(
      extractMetadata(file(makePngHeader(5000, 5000))),
    ).resolves.toMatchObject({
      width: 5000,
      height: 5000,
      wasDownscaled: true,
    });
  });

  it("finds WebP EXIF orientation after the encoded image chunk", async () => {
    const header = makeWebpHeader(2, 3);
    const imageChunk = webpChunk("VP8 ", new Uint8Array(16));
    const exifData = Uint8Array.from([
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a, 0x00, 0x08, 0x00,
      0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00,
      0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);
    const exifChunk = webpChunk("EXIF", exifData);
    const bytes = concatenate(header, imageChunk, exifChunk);
    new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);

    await expect(extractMetadata(file(bytes))).resolves.toMatchObject({
      width: 3,
      height: 2,
      orientation: 6,
      mime: "image/webp",
    });
  });
});

describe("decodeImage", () => {
  it("passes explicit EXIF orientation and returns decoded pixel dimensions", async () => {
    installImageDataMock();
    const close = vi.fn();
    const drawImage = vi.fn();
    const bitmap = {
      width: 3,
      height: 2,
      close,
    };
    const createBitmap = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal("createImageBitmap", createBitmap);
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext() {
          return {
            drawImage,
            getImageData: (
              _x: number,
              _y: number,
              width: number,
              height: number,
            ) => new ImageData(width, height),
          };
        }
      },
    );

    const decoded = await decodeImage(
      file(makeJpegHeader(2, 3, 6), "oriented.jpg"),
    );

    expect(createBitmap).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.objectContaining({ imageOrientation: "from-image" }),
    );
    expect(decoded).toMatchObject({
      originalWidth: 3,
      originalHeight: 2,
      workingWidth: 3,
      workingHeight: 2,
      wasDownscaled: false,
    });
    expect(close).toHaveBeenCalledOnce();
    expect(drawImage).toHaveBeenCalledOnce();
  });

  it("requests a bounded resize for images above the working megapixel cap", async () => {
    installImageDataMock();
    const createBitmap = vi.fn().mockResolvedValue({
      width: 1000,
      height: 500,
      close: vi.fn(),
    });
    vi.stubGlobal("createImageBitmap", createBitmap);
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext() {
          return {
            drawImage: vi.fn(),
            getImageData: (
              _x: number,
              _y: number,
              width: number,
              height: number,
            ) => new ImageData(width, height),
          };
        }
      },
    );

    const decoded = await decodeImage(file(makePngHeader(2000, 1000)), {
      workingMegapixels: 0.5,
    });
    const options = createBitmap.mock.calls[0]?.[1] as ImageBitmapOptions;

    expect(options).toMatchObject({
      imageOrientation: "from-image",
      resizeWidth: 1000,
      resizeHeight: 500,
      resizeQuality: "high",
    });
    expect(decoded.wasDownscaled).toBe(true);
    expect(decoded.originalWidth * decoded.originalHeight).toBe(2_000_000);
    expect(decoded.workingWidth * decoded.workingHeight).toBeLessThanOrEqual(
      500_000,
    );
  });
});

describe("makeAnalysisImage", () => {
  it("returns an independent copy when the image already fits", () => {
    installImageDataMock();
    const original = testImageData(2, 1, [0, 10, 20, 255, 40, 50, 60, 255]);

    const analysis = makeAnalysisImage(original, 2);

    expect(analysis).not.toBe(original);
    expect(analysis.data).not.toBe(original.data);
    expect(Array.from(analysis.data)).toEqual(Array.from(original.data));
  });

  it("area-averages pixels while preserving aspect ratio", () => {
    installImageDataMock();
    const source = testImageData(
      2,
      2,
      [
        0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 255, 255, 255,
        255,
      ],
    );

    const analysis = makeAnalysisImage(source, 1);

    expect(analysis.width).toBe(1);
    expect(analysis.height).toBe(1);
    expect(Array.from(analysis.data)).toEqual([139, 139, 139, 255]);
  });

  it("throws a typed image validation error for invalid file input", async () => {
    await expect(validateFile(file(new Uint8Array()))).rejects.toBeInstanceOf(
      ImageValidationError,
    );
  });
});
