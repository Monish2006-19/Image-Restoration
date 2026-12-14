import { cloneImage, makeResult, validatePixelImage } from "./pixels";
import type {
  DenoiseParameters,
  OpenCvAdapter,
  PixelImage,
  RestorationResult,
} from "./types";

export function denoise(
  image: PixelImage,
  parameters: DenoiseParameters,
  adapter: OpenCvAdapter,
): RestorationResult {
  validatePixelImage(image);
  if (
    !Number.isFinite(parameters.strength) ||
    parameters.strength < 0 ||
    parameters.strength > 1
  ) {
    throw new RangeError("strength must be between 0 and 1.");
  }

  const output =
    parameters.strength === 0
      ? cloneImage(image)
      : adapter.denoise(image, parameters);
  return makeResult(output, {
    operation: "denoise",
    parameters: {
      method: parameters.method,
      strength: parameters.strength,
    },
  });
}
