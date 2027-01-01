import { describe, expect, it } from "vitest";
import {
  clahe,
  createOpenCvAdapter,
  denoise,
  gammaCorrection,
  resize,
  unsharpMask,
  withMats,
} from "../../src/lib/restoration";
import type { OpenCvRuntime, PixelImage } from "../../src/lib/restoration";

class FakeMat {
  readonly data: Uint8Array;

  constructor(
    readonly rows = 1,
    readonly cols = 1,
    type = 1,
  ) {
    const channelCount = type === 1 ? 1 : type;
    this.data = new Uint8Array(rows * cols * channelCount);
    liveMats.add(this);
  }

  delete(): void {
    liveMats.delete(this);
  }
}

class FakeSize {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
}

class FakeClahe {
  constructor(
    readonly clipLimit: number,
    readonly gridSize: FakeSize,
  ) {}

  apply(source: FakeMat, destination: FakeMat): void {
    for (let index = 0; index < source.data.length; index += 1) {
      destination.data[index] = Math.min(255, (source.data[index] ?? 0) + 10);
    }
  }

  delete(): void {}
}

const liveMats = new Set<FakeMat>();

function makeImage(width = 4, height = 2): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const offset = pixel * 4;
    const value = pixel < width ? 40 : 200;
    data[offset] = value;
    data[offset + 1] = Math.min(255, value + 10);
    data[offset + 2] = Math.max(0, value - 10);
    data[offset + 3] = 123;
  }
  return { data, width, height };
}

function makeFakeCv(options: { failOnColorConversion?: boolean } = {}): {
  runtime: OpenCvRuntime;
  getNlmCalls: () => number;
} {
  let nlmCalls = 0;
  const runtime: OpenCvRuntime = {
    Mat: FakeMat,
    Size: FakeSize,
    CV_8UC1: 1,
    CV_8UC3: 3,
    CV_8UC4: 4,
    COLOR_RGBA2Lab: 10,
    COLOR_Lab2RGBA: 11,
    COLOR_RGBA2RGB: 12,
    COLOR_RGBA2GRAY: 14,
    COLOR_RGB2RGBA: 13,
    INTER_AREA: 20,
    INTER_CUBIC: 21,
    INTER_LANCZOS4: 22,
    cvtColor(source, destination, code) {
      if (options.failOnColorConversion) {
        throw new Error("simulated conversion failure");
      }

      if (code === runtime.COLOR_RGBA2Lab) {
        for (let pixel = 0; pixel < source.rows * source.cols; pixel += 1) {
          const sourceOffset = pixel * 4;
          const targetOffset = pixel * 3;
          const luma = Math.round(
            0.2126 * (source.data[sourceOffset] ?? 0) +
              0.7152 * (source.data[sourceOffset + 1] ?? 0) +
              0.0722 * (source.data[sourceOffset + 2] ?? 0),
          );
          destination.data[targetOffset] = luma;
          destination.data[targetOffset + 1] = 128;
          destination.data[targetOffset + 2] = 128;
        }
      } else if (code === runtime.COLOR_Lab2RGBA) {
        for (let pixel = 0; pixel < source.rows * source.cols; pixel += 1) {
          const value = source.data[pixel * 3] ?? 0;
          const offset = pixel * 4;
          destination.data[offset] = value;
          destination.data[offset + 1] = value;
          destination.data[offset + 2] = value;
          destination.data[offset + 3] = 255;
        }
      } else if (code === runtime.COLOR_RGBA2RGB) {
        for (let pixel = 0; pixel < source.rows * source.cols; pixel += 1) {
          for (let channel = 0; channel < 3; channel += 1) {
            destination.data[pixel * 3 + channel] =
              source.data[pixel * 4 + channel] ?? 0;
          }
        }
      } else if (code === runtime.COLOR_RGBA2GRAY) {
        for (let pixel = 0; pixel < source.rows * source.cols; pixel += 1) {
          destination.data[pixel] = Math.round(
            0.2126 * (source.data[pixel * 4] ?? 0) +
              0.7152 * (source.data[pixel * 4 + 1] ?? 0) +
              0.0722 * (source.data[pixel * 4 + 2] ?? 0),
          );
        }
      } else if (code === runtime.COLOR_RGB2RGBA) {
        for (let pixel = 0; pixel < source.rows * source.cols; pixel += 1) {
          for (let channel = 0; channel < 3; channel += 1) {
            destination.data[pixel * 4 + channel] =
              source.data[pixel * 3 + channel] ?? 0;
          }
          destination.data[pixel * 4 + 3] = 255;
        }
      }
    },
    CLAHE: FakeClahe,
    fastNlMeansDenoisingColored(source, destination) {
      nlmCalls += 1;
      destination.data.set(source.data);
      if (destination.data.length > 0) {
        destination.data[0] = Math.max(0, (destination.data[0] ?? 0) - 5);
      }
    },
    fastNlMeansDenoising(source, destination) {
      nlmCalls += 1;
      destination.data.set(source.data);
      if (destination.data.length > 0) {
        destination.data[0] = Math.max(0, (destination.data[0] ?? 0) - 5);
      }
    },
    GaussianBlur(source, destination) {
      destination.data.set(source.data);
      if (destination.data.length > 0) {
        destination.data[0] = Math.max(0, (destination.data[0] ?? 0) - 5);
      }
    },
    medianBlur(source, destination) {
      destination.data.set(source.data);
      if (destination.data.length > 0) {
        destination.data[0] = Math.max(0, (destination.data[0] ?? 0) - 5);
      }
    },
    bilateralFilter(source, destination) {
      destination.data.set(source.data);
      if (destination.data.length > 0) {
        destination.data[0] = Math.max(0, (destination.data[0] ?? 0) - 5);
      }
    },
    resize(source, destination, size) {
      for (let y = 0; y < size.height; y += 1) {
        for (let x = 0; x < size.width; x += 1) {
          const sourceX = Math.min(
            source.cols - 1,
            Math.floor((x * source.cols) / size.width),
          );
          const sourceY = Math.min(
            source.rows - 1,
            Math.floor((y * source.rows) / size.height),
          );
          for (let channel = 0; channel < 4; channel += 1) {
            destination.data[(y * size.width + x) * 4 + channel] =
              source.data[(sourceY * source.cols + sourceX) * 4 + channel] ?? 0;
          }
        }
      }
    },
  };
  return { runtime, getNlmCalls: () => nlmCalls };
}

function expectValidPixels(image: PixelImage): void {
  expect(image.data).toHaveLength(image.width * image.height * 4);
  for (const value of image.data) {
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(255);
  }
}

describe("restoration operations", () => {
  it("uses luma-only gamma correction and leaves the input unchanged", () => {
    const image = makeImage();
    const original = new Uint8ClampedArray(image.data);
    const identity = gammaCorrection(image, { strength: 0 });
    const restored = gammaCorrection(image, { strength: 0.8 });

    expect(identity.image.data).toEqual(image.data);
    expect(restored.image.data).not.toEqual(image.data);
    expect(restored.image.width).toBe(image.width);
    expect(restored.image.height).toBe(image.height);
    expect(
      Array.from(restored.image.data).filter((_, index) => index % 4 === 3),
    ).toEqual(Array.from(image.data).filter((_, index) => index % 4 === 3));
    expect(image.data).toEqual(original);
    expectValidPixels(restored.image);
  });

  it("applies an edge-limited luma unsharp mask and has a zero-amount identity", () => {
    const image = makeImage();
    const original = new Uint8ClampedArray(image.data);
    const identity = unsharpMask(image, {
      radius: 1.5,
      amount: 0,
      threshold: 0,
    });
    const restored = unsharpMask(image, {
      radius: 1.5,
      amount: 2,
      threshold: 0,
      maxOvershoot: 8,
    });

    expect(identity.image.data).toEqual(image.data);
    expect(restored.image.data).not.toEqual(image.data);
    expect(image.data).toEqual(original);
    expectValidPixels(restored.image);
  });

  it("runs CLAHE on Lab luminance and releases all Mats", () => {
    const image = makeImage();
    const original = new Uint8ClampedArray(image.data);
    const adapter = createOpenCvAdapter(makeFakeCv().runtime);
    const result = clahe(
      image,
      { clipLimit: 2, tileGridWidth: 4, tileGridHeight: 4 },
      adapter,
    );

    expect(result.image.data).not.toEqual(image.data);
    expect(result.image.width).toBe(image.width);
    expect(result.image.height).toBe(image.height);
    expect(result.metadata.operation).toBe("clahe");
    expect(image.data).toEqual(original);
    expect(liveMats.size).toBe(0);
    expectValidPixels(result.image);
  });

  it.each(["gaussian", "median", "bilateral", "nlm"] as const)(
    "handles %s denoising with identity at zero strength and no Mat leaks",
    (method) => {
      const image = makeImage();
      const original = new Uint8ClampedArray(image.data);
      const fakeCv = makeFakeCv();
      const adapter = createOpenCvAdapter(fakeCv.runtime);
      const identity = denoise(image, { method, strength: 0 }, adapter);
      const result = denoise(image, { method, strength: 0.5 }, adapter);

      expect(identity.image.data).toEqual(image.data);
      expect(result.image.width).toBe(image.width);
      expect(result.image.height).toBe(image.height);
      expect(liveMats.size).toBe(0);
      expect(result.image.data).not.toEqual(image.data);
      expect(image.data).toEqual(original);
      expect(fakeCv.getNlmCalls()).toBe(method === "nlm" ? 1 : 0);
      expectValidPixels(result.image);
    },
  );

  it("verifies grayscale and colored NLM bindings without leaking Mats", () => {
    const fakeCv = makeFakeCv();
    const adapter = createOpenCvAdapter(fakeCv.runtime);
    const result = adapter.verifyNlmBindings(makeImage());

    expect(fakeCv.getNlmCalls()).toBe(2);
    expect(result).toEqual({
      grayscaleChanged: true,
      grayscaleValid: true,
      coloredChanged: true,
      coloredValid: true,
    });
    expect(liveMats.size).toBe(0);
  });

  it("preserves aspect ratio and chooses an output within resize bounds", () => {
    const image = makeImage(4, 2);
    const original = new Uint8ClampedArray(image.data);
    const adapter = createOpenCvAdapter(makeFakeCv().runtime);
    const result = resize(image, { width: 2, height: 2 }, adapter);

    expect(result.image.width).toBe(2);
    expect(result.image.height).toBe(1);
    expect(result.metadata.operation).toBe("resize");
    expect(result.metadata.parameters.interpolation).toBe("area");
    expect(liveMats.size).toBe(0);
    expect(image.data).toEqual(original);
    expectValidPixels(result.image);
  });

  it("releases allocated Mats when an OpenCV operation throws", () => {
    const adapter = createOpenCvAdapter(
      makeFakeCv({ failOnColorConversion: true }).runtime,
    );

    expect(() =>
      clahe(
        makeImage(),
        { clipLimit: 2, tileGridWidth: 4, tileGridHeight: 4 },
        adapter,
      ),
    ).toThrow("simulated conversion failure");
    expect(liveMats.size).toBe(0);
  });

  it("releases owned Mats when a callback throws", () => {
    expect(() =>
      withMats((own) => {
        own(new FakeMat(1, 1, 1));
        throw new Error("operation failed");
      }),
    ).toThrow("operation failed");
    expect(liveMats.size).toBe(0);
  });

  it("attempts every Mat cleanup and surfaces deletion errors", () => {
    class FailingMat extends FakeMat {
      override delete(): void {
        super.delete();
        throw new Error("simulated delete failure");
      }
    }

    expect(() =>
      withMats((own) => {
        own(new FakeMat(1, 1, 1));
        own(new FailingMat(1, 1, 1));
      }),
    ).toThrow(AggregateError);
    expect(liveMats.size).toBe(0);
  });
});
