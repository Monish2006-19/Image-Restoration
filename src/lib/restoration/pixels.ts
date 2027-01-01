import { RestorationError } from "./types";
import type {
  PixelImage,
  RestorationMetadata,
  RestorationResult,
} from "./types";

export function validatePixelImage(image: PixelImage): void {
  if (
    !Number.isInteger(image.width) ||
    !Number.isInteger(image.height) ||
    image.width <= 0 ||
    image.height <= 0 ||
    image.data.length !== image.width * image.height * 4
  ) {
    throw new RestorationError(
      "Pixel data must contain exactly four channels for every pixel.",
    );
  }
}

export function makeResult(
  image: PixelImage,
  metadata: Omit<RestorationMetadata, "outputWidth" | "outputHeight">,
): RestorationResult {
  return {
    image,
    metadata: {
      ...metadata,
      outputWidth: image.width,
      outputHeight: image.height,
    },
  };
}

export function cloneImage(image: PixelImage): PixelImage {
  validatePixelImage(image);
  return {
    data: new Uint8ClampedArray(image.data),
    width: image.width,
    height: image.height,
  };
}
