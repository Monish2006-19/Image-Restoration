import { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
import type { AnalysisPixelData, BrightnessResult } from "./types";
import { makeResult, percentile, readLuma, withMetrics } from "./pixels";

export function detectBrightness(image: AnalysisPixelData): BrightnessResult {
  const luma = readLuma(image);
  const sorted = [...luma].sort((a, b) => a - b);
  let sum = 0;
  let clippedShadows = 0;
  let clippedHighlights = 0;
  for (const value of luma) {
    sum += value;
    if (value <= DETECTOR_PARAMETERS.brightness.shadowClipLuma / 255) {
      clippedShadows += 1;
    }
    if (value >= DETECTOR_PARAMETERS.brightness.highlightClipLuma / 255) {
      clippedHighlights += 1;
    }
  }

  const meanLuma = (sum / luma.length) * 255;
  const p5 = percentile(sorted, 0.05) * 255;
  const p50 = percentile(sorted, 0.5) * 255;
  const p95 = percentile(sorted, 0.95) * 255;
  const clippedShadowFraction = clippedShadows / luma.length;
  const clippedHighlightFraction = clippedHighlights / luma.length;
  const dynamicRange = p95 - p5;
  const midpointPosition =
    dynamicRange > DETECTOR_PARAMETERS.brightness.minimumRobustRange
      ? (p50 - p5) / dynamicRange
      : 0.5;
  const centerBias = Math.abs(midpointPosition - 0.5) * 2;
  const clippingScore = Math.min(
    1,
    (clippedShadowFraction + clippedHighlightFraction) *
      DETECTOR_PARAMETERS.brightness.clippingMultiplier,
  );
  const score = Math.max(centerBias, clippingScore);

  return withMetrics(
    makeResult(
      score,
      DETECTOR_THRESHOLDS.brightness,
      `Mean luma is ${meanLuma.toFixed(1)}; p5/p50/p95 are ${p5.toFixed(1)}/${p50.toFixed(1)}/${p95.toFixed(1)}; clipped shadow/highlight fractions are ${clippedShadowFraction.toFixed(3)}/${clippedHighlightFraction.toFixed(3)}.`,
    ),
    {
      meanLuma,
      p5,
      p50,
      p95,
      clippedShadowFraction,
      clippedHighlightFraction,
    },
  );
}
