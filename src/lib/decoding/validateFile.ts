import { getOrientedDimensions, readImageHeader } from "./headers";
import {
  ImageValidationError,
  type ImageValidationLimits,
  type ValidatedImageHeader,
} from "./types";

export const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;
export const DEFAULT_MAX_MEGAPIXELS = 48;
export const DEFAULT_WORKING_MEGAPIXELS = 24;

function validateLimit(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number.`);
  }
}

export async function validateFile(
  file: Blob,
  limits: ImageValidationLimits = {},
): Promise<ValidatedImageHeader> {
  const maxBytes = limits.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxMegapixels = limits.maxMegapixels ?? DEFAULT_MAX_MEGAPIXELS;
  validateLimit(maxBytes, "maxBytes");
  validateLimit(maxMegapixels, "maxMegapixels");

  if (file.size === 0) {
    throw new ImageValidationError("EMPTY_FILE", "The selected file is empty.");
  }
  if (file.size > maxBytes) {
    throw new ImageValidationError(
      "FILE_TOO_LARGE",
      `The file exceeds the ${maxBytes}-byte size limit.`,
    );
  }

  const header = await readImageHeader(file);
  if (
    !Number.isInteger(header.width) ||
    !Number.isInteger(header.height) ||
    header.width <= 0 ||
    header.height <= 0
  ) {
    throw new ImageValidationError(
      "INVALID_DIMENSIONS",
      "The image header contains invalid dimensions.",
    );
  }

  const dimensions = getOrientedDimensions(
    header.width,
    header.height,
    header.orientation,
  );
  if ((dimensions.width * dimensions.height) / 1_000_000 > maxMegapixels) {
    throw new ImageValidationError(
      "IMAGE_TOO_LARGE",
      `The image exceeds the ${maxMegapixels}-megapixel limit.`,
    );
  }

  return header;
}
