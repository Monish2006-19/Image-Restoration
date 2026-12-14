export type SupportedImageMime = "image/jpeg" | "image/png" | "image/webp";

export type ImageValidationErrorCode =
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "TRUNCATED_FILE"
  | "INVALID_HEADER"
  | "INVALID_DIMENSIONS"
  | "IMAGE_TOO_LARGE"
  | "DECODE_FAILED";

export interface ImageValidationLimits {
  maxBytes?: number;
  maxMegapixels?: number;
  workingMegapixels?: number;
}

export interface DecodedImage {
  imageData: ImageData;
  originalWidth: number;
  originalHeight: number;
  workingWidth: number;
  workingHeight: number;
  wasDownscaled: boolean;
}

export interface ImageMetadata {
  width: number;
  height: number;
  size: number;
  mime: SupportedImageMime;
  orientation: number;
  wasDownscaled: boolean;
}

export interface ValidatedImageHeader {
  mime: SupportedImageMime;
  width: number;
  height: number;
  orientation: number;
}

export class ImageValidationError extends Error {
  readonly code: ImageValidationErrorCode;

  constructor(code: ImageValidationErrorCode, message: string) {
    super(message);
    this.name = "ImageValidationError";
    this.code = code;
  }
}
