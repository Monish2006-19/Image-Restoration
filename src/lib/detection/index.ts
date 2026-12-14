export { detectBlur } from "./blur";
export { detectNoise } from "./noise";
export { detectBrightness } from "./brightness";
export { detectContrast } from "./contrast";
export { detectPixelation } from "./pixelation";
export { detectCompression } from "./compression";
export { DETECTOR_PARAMETERS, DETECTOR_THRESHOLDS } from "./thresholds";
export type {
  AnalysisPixelData,
  DegradationReport,
  DegradationResult,
  EstimatedSeverity,
  BlurResult,
  NoiseResult,
  BrightnessResult,
  ContrastResult,
  PixelationResult,
  CompressionResult,
} from "./types";

import { detectBlur } from "./blur";
import { detectNoise } from "./noise";
import { detectBrightness } from "./brightness";
import { detectContrast } from "./contrast";
import { detectPixelation } from "./pixelation";
import { detectCompression } from "./compression";
import type { AnalysisPixelData, DegradationReport } from "./types";

export function analyzeDegradation(
  image: AnalysisPixelData,
  sourceFormat = "unknown",
): DegradationReport {
  return {
    blur: detectBlur(image),
    noise: detectNoise(image),
    brightness: detectBrightness(image),
    contrast: detectContrast(image),
    pixelation: detectPixelation(image),
    compression: detectCompression(image, sourceFormat),
  };
}
