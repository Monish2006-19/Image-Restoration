import { getOrientedDimensions, readImageHeader } from "../decoding/headers";
import { ThumbnailGenerationError } from "./errors";

export const MAX_THUMBNAIL_SIDE = 256;

function makeCanvas(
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
  throw new ThumbnailGenerationError(
    "Canvas encoding is unavailable in this browser.",
  );
}

async function canvasToBlob(
  canvas: OffscreenCanvas | HTMLCanvasElement,
): Promise<Blob> {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob({ type: "image/png" });
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob: Blob | null) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(
          new ThumbnailGenerationError("The thumbnail could not be encoded."),
        );
      }
    }, "image/png");
  });
}

export async function createThumbnail(blob: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== "function") {
    throw new ThumbnailGenerationError(
      "ImageBitmap decoding is unavailable in this browser.",
    );
  }

  const header = await readImageHeader(blob);
  const oriented = getOrientedDimensions(
    header.width,
    header.height,
    header.orientation,
  );
  const scale = Math.min(
    1,
    MAX_THUMBNAIL_SIDE / Math.max(oriented.width, oriented.height),
  );
  const width = Math.max(1, Math.round(oriented.width * scale));
  const height = Math.max(1, Math.round(oriented.height * scale));

  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(blob, {
      imageOrientation: "from-image",
      ...(scale < 1 ? { resizeWidth: width, resizeHeight: height } : {}),
    });
    const canvas = makeCanvas(width, height);
    const context =
      typeof OffscreenCanvas !== "undefined" &&
      canvas instanceof OffscreenCanvas
        ? canvas.getContext("2d")
        : (canvas as HTMLCanvasElement).getContext("2d");
    if (!context) {
      throw new ThumbnailGenerationError(
        "A 2D canvas context could not be created.",
      );
    }

    context.drawImage(bitmap, 0, 0, width, height);
    const thumbnail = await canvasToBlob(canvas);
    if (Math.max(width, height) > MAX_THUMBNAIL_SIDE) {
      throw new ThumbnailGenerationError(
        "The generated thumbnail exceeds the 256-pixel limit.",
      );
    }
    return thumbnail;
  } catch (error) {
    if (error instanceof ThumbnailGenerationError) {
      throw error;
    }
    throw new ThumbnailGenerationError(
      "The image thumbnail could not be generated.",
      { cause: error },
    );
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // Closing a bitmap is best-effort cleanup.
      }
    }
  }
}
