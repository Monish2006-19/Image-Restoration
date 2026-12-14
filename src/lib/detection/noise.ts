import { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
import type { AnalysisPixelData, NoiseResult } from "./types";
import { makeResult, median, readLuma, withMetrics } from "./pixels";

export function detectNoise(image: AnalysisPixelData): NoiseResult {
  const luma = readLuma(image);
  const { width, height } = image;
  const residuals: number[] = [];

  if (width >= 5 && height >= 5) {
    for (let y = 2; y < height - 2; y += 1) {
      for (let x = 2; x < width - 2; x += 1) {
        const index = y * width + x;
        const leftMean =
          ((luma[index - width - 1] ?? 0) +
            (luma[index - 1] ?? 0) +
            (luma[index + width - 1] ?? 0)) /
          3;
        const rightMean =
          ((luma[index - width + 1] ?? 0) +
            (luma[index + 1] ?? 0) +
            (luma[index + width + 1] ?? 0)) /
          3;
        const aboveMean =
          ((luma[index - width - 1] ?? 0) +
            (luma[index - width] ?? 0) +
            (luma[index - width + 1] ?? 0)) /
          3;
        const belowMean =
          ((luma[index + width - 1] ?? 0) +
            (luma[index + width] ?? 0) +
            (luma[index + width + 1] ?? 0)) /
          3;
        const gradient = Math.hypot(
          (rightMean - leftMean) / 2,
          (belowMean - aboveMean) / 2,
        );
        if (gradient > DETECTOR_PARAMETERS.noise.flatPatchGradientLimit) {
          continue;
        }

        let localMinimum = 1;
        let localMaximum = 0;
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const value = luma[index + dy * width + dx] ?? 0;
            localMinimum = Math.min(localMinimum, value);
            localMaximum = Math.max(localMaximum, value);
          }
        }
        if (
          localMaximum - localMinimum >
          DETECTOR_PARAMETERS.noise.flatPatchRangeLimit
        ) {
          continue;
        }

        let neighborSum = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx !== 0 || dy !== 0) {
              neighborSum += luma[index + dy * width + dx] ?? 0;
            }
          }
        }
        residuals.push((luma[index] ?? 0) - neighborSum / 8);
      }
    }
  }

  const residualMedian = median(residuals);
  const absoluteDeviations = residuals.map((value) =>
    Math.abs(value - residualMedian),
  );
  const estimatedNoiseSigma =
    (DETECTOR_PARAMETERS.noise.madMultiplier * median(absoluteDeviations)) /
    Math.sqrt(DETECTOR_PARAMETERS.noise.residualVarianceFactor);
  const score =
    residuals.length === 0
      ? 0
      : Math.max(
          0,
          (estimatedNoiseSigma - DETECTOR_PARAMETERS.noise.baseline) /
            DETECTOR_PARAMETERS.noise.scoreScale,
        );

  return withMetrics(
    makeResult(
      score,
      DETECTOR_THRESHOLDS.noise,
      residuals.length === 0
        ? "No sufficiently flat patches were available for the robust high-pass noise estimate."
        : `The robust high-pass residual estimate is ${estimatedNoiseSigma.toFixed(4)} over ${residuals.length} flat-patch samples.`,
    ),
    { estimatedNoiseSigma, flatSampleCount: residuals.length },
  );
}
