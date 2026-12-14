import { cloneImage, makeResult, validatePixelImage } from "./pixels";
import type { PixelImage, RestorationResult } from "./types";

export interface GammaCorrectionParameters {
  strength: number;
}

function assertStrength(strength: number): void {
  if (!Number.isFinite(strength) || strength < 0 || strength > 1) {
    throw new RangeError("strength must be between 0 and 1.");
  }
}

export function gammaCorrection(
  image: PixelImage,
  parameters: GammaCorrectionParameters,
): RestorationResult {
  validatePixelImage(image);
  assertStrength(parameters.strength);
  if (parameters.strength === 0) {
    return makeResult(cloneImage(image), {
      operation: "gamma",
      parameters: { strength: 0, gamma: 1 },
    });
  }

  const gamma = 1 + parameters.strength;
  const lookup = new Uint8Array(256);
  for (let value = 0; value < lookup.length; value += 1) {
    lookup[value] = Math.round(Math.pow(value / 255, gamma) * 255);
  }

  const output = cloneImage(image);
  for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
    const offset = pixel * 4;
    const red = image.data[offset] ?? 0;
    const green = image.data[offset + 1] ?? 0;
    const blue = image.data[offset + 2] ?? 0;
    const luma = Math.round(0.2126 * red + 0.7152 * green + 0.0722 * blue);
    const correctedLuma = lookup[luma] ?? luma;
    const scale = luma === 0 ? 0 : correctedLuma / luma;

    output.data[offset] = Math.round(red * scale);
    output.data[offset + 1] = Math.round(green * scale);
    output.data[offset + 2] = Math.round(blue * scale);
  }

  return makeResult(output, {
    operation: "gamma",
    parameters: { strength: parameters.strength, gamma },
  });
}
