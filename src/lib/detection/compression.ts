import { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
import type { AnalysisPixelData, CompressionResult } from "./types";
import { makeResult, readLuma, withMetrics } from "./pixels";

function ringingAlongLine(
  luma: Float64Array,
  width: number,
  height: number,
  horizontal: boolean,
): number {
  const lineCount = horizontal ? height : width;
  const lineLength = horizontal ? width : height;
  let ringing = 0;
  let strongEdgeCount = 0;

  for (let line = 0; line < lineCount; line += 1) {
    const valueAt = (position: number): number =>
      horizontal
        ? (luma[line * width + position] ?? 0)
        : (luma[position * width + line] ?? 0);
    for (let position = 1; position < lineLength - 1; position += 1) {
      const edge = valueAt(position) - valueAt(position - 1);
      const edgeMagnitude = Math.abs(edge);
      if (edgeMagnitude < DETECTOR_PARAMETERS.compression.strongEdgeThreshold) {
        continue;
      }
      let oppositeEnergy = 0;
      let inspected = 0;
      for (const direction of [-1, 1]) {
        for (
          let distance = 1;
          distance <= DETECTOR_PARAMETERS.compression.ringingRadius;
          distance += 1
        ) {
          const gradientPosition = position + direction * distance;
          if (gradientPosition < 1 || gradientPosition >= lineLength) {
            continue;
          }
          const nearbyGradient =
            valueAt(gradientPosition) - valueAt(gradientPosition - 1);
          if (nearbyGradient * edge < 0) {
            oppositeEnergy += Math.abs(nearbyGradient);
          }
          inspected += 1;
        }
      }
      if (inspected > 0) {
        ringing += Math.min(1, oppositeEnergy / (edgeMagnitude + 1e-6));
        strongEdgeCount += 1;
      }
    }
  }

  return strongEdgeCount > 0 ? ringing / strongEdgeCount : 0;
}

export function detectCompression(
  image: AnalysisPixelData,
  sourceFormat: string,
): CompressionResult {
  const normalizedFormat = sourceFormat.toLowerCase().replace(/^image\//, "");
  const isJpeg = normalizedFormat === "jpeg" || normalizedFormat === "jpg";
  if (!isJpeg) {
    return withMetrics(
      makeResult(
        0,
        DETECTOR_THRESHOLDS.compression,
        "JPEG block-artifact analysis is not meaningful for images that were never JPEG; the source format is not identified as JPEG, so no compression severity is inferred.",
      ),
      {
        sourceFormat,
        blockBoundaryDiscontinuity: 0,
        ringingScore: 0,
      },
    );
  }

  const luma = readLuma(image);
  const { width, height } = image;
  const blockSize = DETECTOR_PARAMETERS.compression.blockSize;
  let boundaryEnergy = 0;
  let interiorEnergy = 0;
  let boundaryCount = 0;
  let interiorCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 1; x < width; x += 1) {
      const difference = Math.abs(
        (luma[y * width + x] ?? 0) - (luma[y * width + x - 1] ?? 0),
      );
      if (x % blockSize === 0) {
        boundaryEnergy += difference;
        boundaryCount += 1;
      } else {
        interiorEnergy += difference;
        interiorCount += 1;
      }
    }
  }
  for (let y = 1; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const difference = Math.abs(
        (luma[y * width + x] ?? 0) - (luma[(y - 1) * width + x] ?? 0),
      );
      if (y % blockSize === 0) {
        boundaryEnergy += difference;
        boundaryCount += 1;
      } else {
        interiorEnergy += difference;
        interiorCount += 1;
      }
    }
  }

  const meanBoundary = boundaryCount > 0 ? boundaryEnergy / boundaryCount : 0;
  const meanInterior = interiorCount > 0 ? interiorEnergy / interiorCount : 0;
  const blockBoundaryDiscontinuity =
    meanBoundary + meanInterior > 1e-6
      ? Math.max(
          0,
          (meanBoundary - meanInterior) / (meanBoundary + meanInterior),
        )
      : 0;
  const ringingScore =
    (ringingAlongLine(luma, width, height, true) +
      ringingAlongLine(luma, width, height, false)) /
    2;
  const score =
    DETECTOR_PARAMETERS.compression.boundaryWeight *
      blockBoundaryDiscontinuity +
    DETECTOR_PARAMETERS.compression.ringingWeight * ringingScore;

  return withMetrics(
    makeResult(
      score,
      DETECTOR_THRESHOLDS.compression,
      `JPEG 8x8 boundary discontinuity is ${blockBoundaryDiscontinuity.toFixed(3)} and ringing indicator is ${ringingScore.toFixed(3)}.`,
    ),
    { sourceFormat, blockBoundaryDiscontinuity, ringingScore },
  );
}
