import { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
import type { AnalysisPixelData, BlurResult } from "./types";
import { makeResult, readLuma, withMetrics } from "./pixels";

export function detectBlur(image: AnalysisPixelData): BlurResult {
  const luma = readLuma(image);
  const { width, height } = image;
  if (width < 3 || height < 3) {
    return withMetrics(
      makeResult(
        0,
        DETECTOR_THRESHOLDS.blur,
        "Insufficient image dimensions to estimate blur.",
      ),
      { laplacianVariance: 0, gradientEnergy: 0 },
    );
  }

  let gradientEnergy = 0;
  let laplacianMean = 0;
  let laplacianSquares = 0;
  let sampleCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const center = luma[index] ?? 0;
      const left = luma[index - 1] ?? center;
      const right = luma[index + 1] ?? center;
      const above = luma[index - width] ?? center;
      const below = luma[index + width] ?? center;
      const horizontalGradient = (right - left) / 2;
      const verticalGradient = (below - above) / 2;
      const laplacian = left + right + above + below - 4 * center;
      gradientEnergy += horizontalGradient ** 2 + verticalGradient ** 2;
      laplacianMean += laplacian;
      laplacianSquares += laplacian ** 2;
      sampleCount += 1;
    }
  }

  const meanGradientEnergy = gradientEnergy / sampleCount;
  const meanLaplacian = laplacianMean / sampleCount;
  const laplacianVariance = Math.max(
    0,
    laplacianSquares / sampleCount - meanLaplacian ** 2,
  );
  const laplacianEnergy = Math.sqrt(laplacianVariance);
  const gradientMagnitude = Math.sqrt(meanGradientEnergy);
  const detailEnergy = laplacianEnergy + gradientMagnitude;
  const score =
    detailEnergy < DETECTOR_PARAMETERS.blur.detailFloor
      ? 0
      : 1 - Math.min(1, detailEnergy / DETECTOR_PARAMETERS.blur.energyScale);

  return withMetrics(
    makeResult(
      score,
      DETECTOR_THRESHOLDS.blur,
      `The normalized Laplacian variance is ${laplacianVariance.toFixed(5)} and gradient energy is ${meanGradientEnergy.toFixed(5)}.`,
    ),
    {
      laplacianVariance,
      gradientEnergy: meanGradientEnergy,
    },
  );
}
