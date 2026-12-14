import { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
import type { AnalysisPixelData, PixelationResult } from "./types";
import { makeResult, readLuma, withMetrics } from "./pixels";

interface GridEnergy {
  readonly grid: number;
  readonly offGrid: number;
  readonly gridCount: number;
  readonly offGridCount: number;
}

function measureGridEnergy(
  luma: Float64Array,
  width: number,
  height: number,
  blockSize: number,
): GridEnergy {
  let grid = 0;
  let offGrid = 0;
  let gridCount = 0;
  let offGridCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 1; x < width; x += 1) {
      const energy = Math.abs(
        (luma[y * width + x] ?? 0) - (luma[y * width + x - 1] ?? 0),
      );
      if (x % blockSize === 0) {
        grid += energy;
        gridCount += 1;
      } else {
        offGrid += energy;
        offGridCount += 1;
      }
    }
  }
  for (let y = 1; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const energy = Math.abs(
        (luma[y * width + x] ?? 0) - (luma[(y - 1) * width + x] ?? 0),
      );
      if (y % blockSize === 0) {
        grid += energy;
        gridCount += 1;
      } else {
        offGrid += energy;
        offGridCount += 1;
      }
    }
  }

  return {
    grid: gridCount > 0 ? grid / gridCount : 0,
    offGrid: offGridCount > 0 ? offGrid / offGridCount : 0,
    gridCount,
    offGridCount,
  };
}

export function detectPixelation(image: AnalysisPixelData): PixelationResult {
  const luma = readLuma(image);
  let bestScore = 0;
  let bestRatio = 0;
  let candidateBlockSize: number | null = null;

  for (
    let blockSize = DETECTOR_PARAMETERS.pixelation.minimumBlockSize;
    blockSize <= DETECTOR_PARAMETERS.pixelation.maximumBlockSize;
    blockSize += 1
  ) {
    if (image.width < blockSize * 2 || image.height < blockSize * 2) {
      continue;
    }
    const energy = measureGridEnergy(
      luma,
      image.width,
      image.height,
      blockSize,
    );
    if (energy.gridCount === 0 || energy.offGridCount === 0) {
      continue;
    }
    const excess = Math.max(0, energy.grid - energy.offGrid);
    const score =
      excess / (excess + DETECTOR_PARAMETERS.pixelation.excessScale);
    if (score > bestScore) {
      bestScore = score;
      bestRatio = energy.grid / (energy.offGrid + 1e-6);
      candidateBlockSize = blockSize;
    }
  }

  return withMetrics(
    makeResult(
      bestScore,
      DETECTOR_THRESHOLDS.pixelation,
      candidateBlockSize === null
        ? "The analysis image is too small to compare grid and off-grid edges."
        : `Grid-aligned edge energy is ${bestRatio.toFixed(2)} times off-grid energy at a candidate ${candidateBlockSize}-pixel block size.`,
    ),
    { candidateBlockSize, gridEnergyRatio: bestRatio },
  );
}
