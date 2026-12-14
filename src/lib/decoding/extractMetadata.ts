import { getOrientedDimensions } from "./headers";
import { DEFAULT_WORKING_MEGAPIXELS, validateFile } from "./validateFile";
import type { ImageMetadata, ImageValidationLimits } from "./types";

export async function extractMetadata(
  blob: Blob,
  limits: ImageValidationLimits = {},
): Promise<ImageMetadata> {
  const header = await validateFile(blob, limits);
  const { width, height } = getOrientedDimensions(
    header.width,
    header.height,
    header.orientation,
  );
  const workingMegapixels =
    limits.workingMegapixels ?? DEFAULT_WORKING_MEGAPIXELS;
  if (!Number.isFinite(workingMegapixels) || workingMegapixels <= 0) {
    throw new RangeError("workingMegapixels must be a positive finite number.");
  }

  return {
    width,
    height,
    size: blob.size,
    mime: header.mime,
    orientation: header.orientation,
    wasDownscaled: width * height > workingMegapixels * 1_000_000,
  };
}
