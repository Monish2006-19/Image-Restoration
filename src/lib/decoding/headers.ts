import {
  ImageValidationError,
  type SupportedImageMime,
  type ValidatedImageHeader,
} from "./types";

export const MAX_HEADER_BYTES = 1024 * 1024;
const JPEG_START_OF_IMAGE = [0xff, 0xd8] as const;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const EXIF_PREFIX = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] as const;

function matches(
  bytes: Uint8Array,
  signature: readonly number[],
  offset = 0,
): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16)
  );
}

function parseTiffOrientation(bytes: Uint8Array): number {
  if (bytes.length < 8) {
    return 1;
  }

  const littleEndian =
    bytes[0] === 0x49 && bytes[1] === 0x49
      ? true
      : bytes[0] === 0x4d && bytes[1] === 0x4d
        ? false
        : undefined;
  if (littleEndian === undefined) {
    return 1;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read16 = (offset: number) => view.getUint16(offset, littleEndian);
  const read32 = (offset: number) => view.getUint32(offset, littleEndian);

  if (read16(2) !== 42) {
    return 1;
  }

  const ifdOffset = read32(4);
  if (ifdOffset + 2 > bytes.length) {
    return 1;
  }

  const entryCount = read16(ifdOffset);
  for (let index = 0; index < entryCount; index += 1) {
    const entryOffset = ifdOffset + 2 + index * 12;
    if (entryOffset + 12 > bytes.length) {
      return 1;
    }

    if (
      read16(entryOffset) === 0x0112 &&
      read16(entryOffset + 2) === 3 &&
      read32(entryOffset + 4) >= 1
    ) {
      const orientation = read16(entryOffset + 8);
      return orientation >= 1 && orientation <= 8 ? orientation : 1;
    }
  }

  return 1;
}

function parseExifOrientation(payload: Uint8Array): number {
  if (matches(payload, EXIF_PREFIX)) {
    return parseTiffOrientation(payload.subarray(EXIF_PREFIX.length));
  }
  return parseTiffOrientation(payload);
}

function parseJpeg(bytes: Uint8Array): ValidatedImageHeader {
  if (bytes.length < 4) {
    throw new ImageValidationError(
      "TRUNCATED_FILE",
      "JPEG header is truncated.",
    );
  }

  let offset = 2;
  let orientation = 1;
  let dimensions: { width: number; height: number } | undefined;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    while (bytes[offset] === 0xff) {
      offset += 1;
    }

    const marker = bytes[offset];
    offset += 1;
    if (marker === undefined) {
      break;
    }
    if (marker === 0xd9 || marker === 0xda) {
      break;
    }
    if (
      marker === 0x00 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd8)
    ) {
      continue;
    }
    if (offset + 2 > bytes.length) {
      break;
    }

    const segmentLength =
      ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    if (segmentLength < 2) {
      throw new ImageValidationError(
        "INVALID_HEADER",
        "JPEG segment length is invalid.",
      );
    }

    const dataOffset = offset + 2;
    const endOffset = offset + segmentLength;
    if (endOffset > bytes.length) {
      break;
    }

    if (
      marker === 0xe1 &&
      endOffset - dataOffset >= EXIF_PREFIX.length &&
      matches(bytes, EXIF_PREFIX, dataOffset)
    ) {
      orientation = parseExifOrientation(bytes.subarray(dataOffset, endOffset));
    }

    if (
      ((marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)) &&
      segmentLength >= 7
    ) {
      dimensions = {
        height:
          ((bytes[dataOffset + 1] ?? 0) << 8) | (bytes[dataOffset + 2] ?? 0),
        width:
          ((bytes[dataOffset + 3] ?? 0) << 8) | (bytes[dataOffset + 4] ?? 0),
      };
    }

    offset = endOffset;
  }

  if (!dimensions) {
    throw new ImageValidationError(
      bytes.length < MAX_HEADER_BYTES ? "TRUNCATED_FILE" : "INVALID_HEADER",
      "JPEG dimensions were not found in the image header.",
    );
  }

  return { mime: "image/jpeg", ...dimensions, orientation };
}

function parsePng(bytes: Uint8Array): ValidatedImageHeader {
  if (bytes.length < 24) {
    throw new ImageValidationError(
      "TRUNCATED_FILE",
      "PNG header is truncated.",
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    view.getUint32(8, false) !== 13 ||
    !matches(bytes, [0x49, 0x48, 0x44, 0x52], 12)
  ) {
    throw new ImageValidationError(
      "INVALID_HEADER",
      "PNG IHDR chunk is invalid.",
    );
  }

  return {
    mime: "image/png",
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
    orientation: 1,
  };
}

function parseWebp(bytes: Uint8Array): ValidatedImageHeader {
  if (bytes.length < 20) {
    throw new ImageValidationError(
      "TRUNCATED_FILE",
      "WebP header is truncated.",
    );
  }

  let offset = 12;
  let orientation = 1;

  while (offset + 8 <= bytes.length) {
    const chunkType = String.fromCharCode(
      bytes[offset] ?? 0,
      bytes[offset + 1] ?? 0,
      bytes[offset + 2] ?? 0,
      bytes[offset + 3] ?? 0,
    );
    const chunkSize = new DataView(
      bytes.buffer,
      bytes.byteOffset + offset + 4,
      4,
    ).getUint32(0, true);
    const dataOffset = offset + 8;
    const endOffset = dataOffset + chunkSize;
    const availableBytes = Math.max(
      0,
      Math.min(chunkSize, bytes.length - dataOffset),
    );

    if (chunkType === "EXIF" && availableBytes === chunkSize) {
      orientation = parseExifOrientation(bytes.subarray(dataOffset, endOffset));
    }

    let dimensions: { width: number; height: number } | undefined;
    if (chunkType === "VP8X" && availableBytes >= 10) {
      dimensions = {
        width: readUint24LE(bytes, dataOffset + 4) + 1,
        height: readUint24LE(bytes, dataOffset + 7) + 1,
      };
    }

    if (
      chunkType === "VP8 " &&
      availableBytes >= 10 &&
      matches(bytes, [0x9d, 0x01, 0x2a], dataOffset + 3)
    ) {
      dimensions = {
        width:
          (((bytes[dataOffset + 6] ?? 0) |
            ((bytes[dataOffset + 7] ?? 0) << 8)) &
            0x3fff) >>
          0,
        height:
          (((bytes[dataOffset + 8] ?? 0) |
            ((bytes[dataOffset + 9] ?? 0) << 8)) &
            0x3fff) >>
          0,
      };
    }

    if (
      chunkType === "VP8L" &&
      availableBytes >= 5 &&
      bytes[dataOffset] === 0x2f
    ) {
      const b1 = bytes[dataOffset + 1] ?? 0;
      const b2 = bytes[dataOffset + 2] ?? 0;
      const b3 = bytes[dataOffset + 3] ?? 0;
      const b4 = bytes[dataOffset + 4] ?? 0;
      dimensions = {
        width: 1 + b1 + ((b2 & 0x3f) << 8),
        height: 1 + (b2 >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10),
      };
    }

    if (dimensions) {
      return { mime: "image/webp", ...dimensions, orientation };
    }

    if (endOffset > bytes.length) {
      break;
    }
    offset = endOffset + (chunkSize % 2);
  }

  throw new ImageValidationError(
    bytes.length < MAX_HEADER_BYTES ? "TRUNCATED_FILE" : "INVALID_HEADER",
    "WebP image dimensions were not found in the image header.",
  );
}

export function detectImageHeader(bytes: Uint8Array): ValidatedImageHeader {
  if (matches(bytes, JPEG_START_OF_IMAGE)) {
    return parseJpeg(bytes);
  }
  if (matches(bytes, PNG_SIGNATURE)) {
    return parsePng(bytes);
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) {
    return parseWebp(bytes);
  }

  throw new ImageValidationError(
    bytes.length === 0 ? "EMPTY_FILE" : "UNSUPPORTED_FORMAT",
    bytes.length === 0
      ? "The selected file is empty."
      : "Only JPEG, PNG, and WebP image signatures are supported.",
  );
}

export async function readImageHeader(
  blob: Blob,
): Promise<ValidatedImageHeader> {
  let bytes: Uint8Array;
  try {
    const header = blob.slice(0, MAX_HEADER_BYTES);
    bytes = new Uint8Array(await header.arrayBuffer());
  } catch {
    throw new ImageValidationError(
      "TRUNCATED_FILE",
      "The image header could not be read.",
    );
  }

  const imageHeader = detectImageHeader(bytes);
  if (imageHeader.mime === "image/webp") {
    imageHeader.orientation = await readWebpExifOrientation(blob);
  }
  return imageHeader;
}

async function readWebpExifOrientation(blob: Blob): Promise<number> {
  let offset = 12;

  for (
    let chunkIndex = 0;
    chunkIndex < 128 && offset + 8 <= blob.size;
    chunkIndex += 1
  ) {
    try {
      const chunkHeader = new Uint8Array(
        await blob.slice(offset, offset + 8).arrayBuffer(),
      );
      if (chunkHeader.length !== 8) {
        return 1;
      }

      const chunkType = String.fromCharCode(...chunkHeader.subarray(0, 4));
      const chunkSize = new DataView(
        chunkHeader.buffer,
        chunkHeader.byteOffset + 4,
        4,
      ).getUint32(0, true);
      const dataOffset = offset + 8;
      if (dataOffset + chunkSize > blob.size) {
        return 1;
      }

      if (chunkType === "EXIF") {
        if (chunkSize > 128 * 1024) {
          return 1;
        }
        return parseExifOrientation(
          new Uint8Array(
            await blob.slice(dataOffset, dataOffset + chunkSize).arrayBuffer(),
          ),
        );
      }

      offset = dataOffset + chunkSize + (chunkSize % 2);
    } catch {
      return 1;
    }
  }

  return 1;
}

export function getOrientedDimensions(
  width: number,
  height: number,
  orientation: number,
): { width: number; height: number } {
  return orientation >= 5 && orientation <= 8
    ? { width: height, height: width }
    : { width, height };
}

export function isSupportedImageMime(mime: string): mime is SupportedImageMime {
  return mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";
}
