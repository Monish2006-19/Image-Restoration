import type {
  AnalysisPixelData,
  DegradationResult,
  EstimatedSeverity,
} from "./types";
import { DETECTOR_THRESHOLDS } from "./thresholds";

type DetectorThreshold = (typeof DETECTOR_THRESHOLDS)[keyof Omit<
  typeof DETECTOR_THRESHOLDS,
  "calibrated"
>];

export function readLuma(image: AnalysisPixelData): Float64Array {
  const { data, width, height } = image;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Number.isSafeInteger(width * height * 4) ||
    data.length < width * height * 4
  ) {
    throw new RangeError("Expected positive dimensions and RGBA pixel data.");
  }

  const luma = new Float64Array(width * height);
  for (let pixel = 0; pixel < luma.length; pixel += 1) {
    const offset = pixel * 4;
    const alpha = (data[offset + 3] ?? 255) / 255;
    const red = data[offset] ?? 0;
    const green = data[offset + 1] ?? 0;
    const blue = data[offset + 2] ?? 0;
    const rgbLuma = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
    luma[pixel] = rgbLuma * alpha + 0.5 * (1 - alpha);
  }
  return luma;
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const lower = sorted[middle - 1] ?? sorted[middle] ?? 0;
  const upper = sorted[middle] ?? lower;
  return sorted.length % 2 === 0 ? (lower + upper) / 2 : upper;
}

export function percentile(
  sortedValues: readonly number[],
  fraction: number,
): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  const index = clamp01(fraction) * (sortedValues.length - 1);
  const lowerIndex = Math.floor(index);
  const upperIndex = Math.ceil(index);
  const lower = sortedValues[lowerIndex] ?? 0;
  const upper = sortedValues[upperIndex] ?? lower;
  return lower + (upper - lower) * (index - lowerIndex);
}

export function makeResult(
  score: number,
  threshold: DetectorThreshold,
  detail: string,
): DegradationResult {
  const normalizedScore = clamp01(score);
  const severity: EstimatedSeverity =
    normalizedScore >= threshold.high
      ? "high"
      : normalizedScore >= threshold.medium
        ? "medium"
        : "low";
  return {
    detected: normalizedScore >= threshold.detected,
    score: normalizedScore,
    severity,
    explanation: `Uncalibrated estimate; estimated severity: ${severity}. ${detail}`,
    calibrated: DETECTOR_THRESHOLDS.calibrated,
  };
}

export function withMetrics<T extends object>(
  result: DegradationResult,
  metrics: T,
): DegradationResult & T {
  return { ...result, ...metrics };
}
