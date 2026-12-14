import { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
import type { AnalysisPixelData, ContrastResult } from "./types";
import { makeResult, percentile, readLuma, withMetrics } from "./pixels";

export function detectContrast(image: AnalysisPixelData): ContrastResult {
  const luma = readLuma(image);
  const sorted = [...luma].sort((a, b) => a - b);
  const histogram = new Uint32Array(256);
  let sum = 0;
  let squares = 0;
  for (const value of luma) {
    const scaled = value * 255;
    const bin = Math.min(255, Math.floor(scaled));
    histogram[bin] = (histogram[bin] ?? 0) + 1;
    sum += scaled;
    squares += scaled ** 2;
  }

  const mean = sum / luma.length;
  const standardDeviation = Math.sqrt(
    Math.max(0, squares / luma.length - mean ** 2),
  );
  const p2ToP98Range =
    (percentile(sorted, 0.98) - percentile(sorted, 0.02)) * 255;
  let histogramEntropy = 0;
  for (const count of histogram) {
    if (count === 0) {
      continue;
    }
    const probability = count / luma.length;
    histogramEntropy -= probability * Math.log2(probability);
  }

  const normalizedDeviation = Math.min(
    1,
    standardDeviation / DETECTOR_PARAMETERS.contrast.standardDeviationScale,
  );
  const normalizedRange = Math.min(
    1,
    p2ToP98Range / DETECTOR_PARAMETERS.contrast.rangeScale,
  );
  const normalizedEntropy = Math.min(
    1,
    histogramEntropy / DETECTOR_PARAMETERS.contrast.entropyScale,
  );
  const score = Math.max(
    0,
    1 -
      (DETECTOR_PARAMETERS.contrast.standardDeviationWeight *
        normalizedDeviation +
        DETECTOR_PARAMETERS.contrast.rangeWeight * normalizedRange +
        DETECTOR_PARAMETERS.contrast.entropyWeight * normalizedEntropy),
  );

  return withMetrics(
    makeResult(
      score,
      DETECTOR_THRESHOLDS.contrast,
      `Luma standard deviation is ${standardDeviation.toFixed(1)}, p2-to-p98 range is ${p2ToP98Range.toFixed(1)}, and 256-bin entropy is ${histogramEntropy.toFixed(2)} bits.`,
    ),
    { standardDeviation, p2ToP98Range, histogramEntropy },
  );
}
