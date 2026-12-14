import { getOrientedDimensions } from "./headers";
import { DEFAULT_WORKING_MEGAPIXELS, validateFile } from "./validateFile";
import {
  ImageValidationError,
  type DecodedImage,
  type ImageValidationLimits,
} from "./types";

export type DecodeImageOptions = ImageValidationLimits;

function createCanvas(
  width: number,
  height: number,
): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  throw new ImageValidationError(
    "DECODE_FAILED",
    "Canvas pixel extraction is not available in this environment.",
  );
}

function readPixels(bitmap: ImageBitmap): ImageData {
  try {
    const canvas = createCanvas(bitmap.width, bitmap.height);
    const context:
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null =
      typeof OffscreenCanvas !== "undefined" &&
      canvas instanceof OffscreenCanvas
        ? canvas.getContext("2d")
        : (canvas as HTMLCanvasElement).getContext("2d");
    if (!context) {
      throw new Error("A 2D canvas context could not be created.");
    }

    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  } catch (error) {
    if (error instanceof ImageValidationError) {
      throw error;
    }
    throw new ImageValidationError(
      "DECODE_FAILED",
      error instanceof Error
        ? error.message
        : "Image pixels could not be read.",
    );
  }
}

export async function decodeImage(
  blob: Blob,
  opts: DecodeImageOptions = {},
): Promise<DecodedImage> {
  const workingMegapixels =
    opts.workingMegapixels ?? DEFAULT_WORKING_MEGAPIXELS;
  if (!Number.isFinite(workingMegapixels) || workingMegapixels <= 0) {
    throw new RangeError("workingMegapixels must be a positive finite number.");
  }

  const header = await validateFile(blob, opts);
  const oriented = getOrientedDimensions(
    header.width,
    header.height,
    header.orientation,
  );
  const originalWidth = oriented.width;
  const originalHeight = oriented.height;
  const shouldDownscale =
    originalWidth * originalHeight > workingMegapixels * 1_000_000;

  let bitmap: ImageBitmap | undefined;
  try {
    const resizeOptions: ImageBitmapOptions = {
      imageOrientation: "from-image",
    };
    if (shouldDownscale) {
      const scale = Math.sqrt(
        (workingMegapixels * 1_000_000) / (originalWidth * originalHeight),
      );
      resizeOptions.resizeWidth = Math.max(
        1,
        Math.floor(originalWidth * scale),
      );
      resizeOptions.resizeHeight = Math.max(
        1,
        Math.floor(originalHeight * scale),
      );
      resizeOptions.resizeQuality = "high";
    }

    bitmap = await createImageBitmap(blob, resizeOptions);
    if (
      shouldDownscale &&
      bitmap.width * bitmap.height > workingMegapixels * 1_000_000
    ) {
      throw new Error(
        "The browser decoder did not honor the requested working-size limit.",
      );
    }
    const imageData = readPixels(bitmap);

    return {
      imageData,
      originalWidth,
      originalHeight,
      workingWidth: bitmap.width,
      workingHeight: bitmap.height,
      wasDownscaled:
        bitmap.width !== originalWidth || bitmap.height !== originalHeight,
    };
  } catch (error) {
    if (error instanceof ImageValidationError) {
      throw error;
    }
    throw new ImageValidationError(
      "DECODE_FAILED",
      error instanceof Error
        ? error.message
        : "The image could not be decoded.",
    );
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // A decoded bitmap is already unusable after close failures.
      }
    }
  }
}
