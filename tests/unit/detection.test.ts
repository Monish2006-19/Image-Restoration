import { describe, expect, it } from "vitest";
import {
  analyzeDegradation,
  detectBlur,
  detectBrightness,
  detectCompression,
  detectContrast,
  detectNoise,
  detectPixelation,
  type AnalysisPixelData,
} from "../../src/lib/detection";

const WIDTH = 128;
const HEIGHT = 96;

function makeProceduralImage(): AnalysisPixelData {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const value =
        127.5 +
        46 * Math.sin(x * 0.16) +
        42 * Math.cos(y * 0.13) +
        31 * Math.sin((x + y) * 0.075);
      const offset = (y * WIDTH + x) * 4;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

function mapLuma(
  image: AnalysisPixelData,
  transform: (value: number, x: number, y: number) => number,
): AnalysisPixelData {
  const data = new Uint8ClampedArray(image.data);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const offset = (y * image.width + x) * 4;
      const value = transform(data[offset] ?? 0, x, y);
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
    }
  }
  return { data, width: image.width, height: image.height };
}

function gaussianBlurPass(image: AnalysisPixelData): AnalysisPixelData {
  const kernel = [1, 2, 1];
  const horizontal = new Float64Array(image.width * image.height);
  const output = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let total = 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        const sourceX = Math.max(0, Math.min(image.width - 1, x + dx));
        total +=
          (image.data[(y * image.width + sourceX) * 4] ?? 0) *
          (kernel[dx + 1] ?? 1);
      }
      horizontal[y * image.width + x] = total / 4;
    }
  }
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let total = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const sourceY = Math.max(0, Math.min(image.height - 1, y + dy));
        total +=
          (horizontal[sourceY * image.width + x] ?? 0) * (kernel[dy + 1] ?? 1);
      }
      const value = total / 4;
      const offset = (y * image.width + x) * 4;
      output[offset] = value;
      output[offset + 1] = value;
      output[offset + 2] = value;
      output[offset + 3] = 255;
    }
  }
  return { data: output, width: image.width, height: image.height };
}

function gaussianSweep(image: AnalysisPixelData): AnalysisPixelData[] {
  const levels = [image];
  for (let count = 0; count < 4; count += 1) {
    levels.push(gaussianBlurPass(levels[levels.length - 1] ?? image));
  }
  return levels;
}

function seededNoise(
  image: AnalysisPixelData,
  amplitude: number,
): AnalysisPixelData {
  let seed = 7461;
  const nextNoise = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0x1_0000_0000) * 2 - 1;
  };
  return mapLuma(image, (value) => value + amplitude * nextNoise());
}

function nearestNeighborScale(
  image: AnalysisPixelData,
  factor: number,
): AnalysisPixelData {
  const data = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const sourceX = Math.floor(x / factor) * factor;
      const sourceY = Math.floor(y / factor) * factor;
      const sourceOffset = (sourceY * image.width + sourceX) * 4;
      const targetOffset = (y * image.width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        data[targetOffset + channel] = image.data[sourceOffset + channel] ?? 0;
      }
    }
  }
  return { data, width: image.width, height: image.height };
}

function expectMonotonic(scores: readonly number[], details = ""): void {
  expect(scores.length).toBeGreaterThan(1);
  for (let index = 1; index < scores.length; index += 1) {
    expect(
      scores[index],
      `Non-monotonic scores: ${scores.join(", ")} ${details}`,
    ).toBeGreaterThanOrEqual(scores[index - 1] ?? 0);
  }
  expect(scores[scores.length - 1]).toBeGreaterThan(scores[0] ?? 0);
}

describe("image degradation estimates", () => {
  const clean = makeProceduralImage();

  it("does not detect a clean procedural image", () => {
    const report = analyzeDegradation(clean, "png");
    for (const [name, result] of Object.entries(report)) {
      expect(
        result.detected,
        `${name}: ${result.score} ${result.explanation}`,
      ).toBe(false);
      expect(result.calibrated).toBe(false);
      expect(result.explanation).toContain("Uncalibrated estimate");
    }
  });

  it("raises the blur score through a Gaussian blur sweep", () => {
    const results = gaussianSweep(clean).map((image) => detectBlur(image));
    expectMonotonic(
      results.map((result) => result.score),
      JSON.stringify(
        results.map(({ score, laplacianVariance, gradientEnergy }) => ({
          score,
          laplacianVariance,
          gradientEnergy,
        })),
      ),
    );
  });

  it("raises the noise score through a seeded noise sweep", () => {
    const scores = [0, 5, 10, 18, 28].map(
      (amplitude) => detectNoise(seededNoise(clean, amplitude)).score,
    );
    expectMonotonic(scores);
  });

  it("does not sample high-contrast texture as flat noise patches", () => {
    const checker = mapLuma(clean, (_value, x, y) =>
      (x + y) % 2 === 0 ? 32 : 224,
    );
    const result = detectNoise(checker);
    expect(result.flatSampleCount).toBe(0);
    expect(result.detected).toBe(false);
  });

  it("raises the brightness score through a gamma sweep", () => {
    const scores = [1, 1.2, 1.5, 1.9, 2.4].map(
      (gamma) =>
        detectBrightness(
          mapLuma(clean, (value) => 255 * (value / 255) ** gamma),
        ).score,
    );
    expectMonotonic(scores);
  });

  it("does not flag a dark image with a healthy dynamic range", () => {
    const darkRamp = mapLuma(
      clean,
      (_value, x) => 18 + (x / (WIDTH - 1)) * 150,
    );
    const result = detectBrightness(darkRamp);
    expect(result.detected).toBe(false);
    expect(result.p95 - result.p5).toBeGreaterThan(100);
  });

  it("raises the contrast score through a contrast-squeeze sweep", () => {
    const scores = [1, 0.8, 0.6, 0.4, 0.2].map(
      (scale) =>
        detectContrast(
          mapLuma(clean, (value) => 127.5 + (value - 127.5) * scale),
        ).score,
    );
    expectMonotonic(scores);
  });

  it("raises the pixelation score as nearest-neighbor blocks grow", () => {
    const scores = [1, 2, 3, 4, 6].map(
      (factor) => detectPixelation(nearestNeighborScale(clean, factor)).score,
    );
    expectMonotonic(scores);
  });

  it("does not infer JPEG artifacts for images that were never JPEG", () => {
    const result = detectCompression(clean, "png");
    expect(result.detected).toBe(false);
    expect(result.explanation).toContain(
      "not meaningful for images that were never JPEG",
    );
  });
});
