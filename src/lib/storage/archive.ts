import {
  Unzip,
  UnzipInflate,
  UnzipPassThrough,
  zip,
  type UnzipFile,
} from "fflate";
import { ImageValidationError } from "../decoding/types";
import { validateFile } from "../decoding/validateFile";
import { StorageArchiveError } from "./errors";
import type {
  ExportManifest,
  ExportManifestJob,
  ImageKind,
  JsonObject,
  JsonValue,
  StoredImage,
  StoredJob,
} from "./types";

const ARCHIVE_FORMAT = "intelligent-image-restoration-history";
const ARCHIVE_VERSION = 1;
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 512 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 10_000;
const IMAGE_PATH = /^images\/([A-Za-z0-9_-]+)\.blob$/;
const STORAGE_ID = /^[A-Za-z0-9_-]{1,128}$/;

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && STORAGE_ID.test(value);
}

function isImageKind(value: unknown): value is ImageKind {
  return value === "original" || value === "restored" || value === "thumbnail";
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function containsControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const characterCode = value.charCodeAt(index);
    if (characterCode <= 0x1f || characterCode === 0x7f) {
      return true;
    }
  }
  return false;
}

function isJsonObject(value: unknown): value is JsonObject {
  return isRecord(value) && isJsonValue(value);
}

interface ParsedHistoryArchive {
  images: StoredImage[];
  jobs: StoredJob[];
}

function concatenate(chunks: Uint8Array[], length: number): Uint8Array {
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function unzipEntries(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    const files = new Map<string, Uint8Array>();
    let expandedBytes = 0;
    let pendingFiles = 0;
    let pushFinished = false;
    let settled = false;
    const seenPaths = new Set<string>();
    const activeFiles = new Set<UnzipFile>();

    const fail = (error: unknown) => {
      if (!settled) {
        settled = true;
        for (const file of activeFiles) {
          file.terminate();
        }
        reject(
          error instanceof StorageArchiveError
            ? error
            : new StorageArchiveError("The history ZIP could not be read.", {
                cause: error,
              }),
        );
      }
    };
    const completeIfReady = () => {
      if (!settled && pushFinished && pendingFiles === 0) {
        settled = true;
        resolve(files);
      }
    };

    const unzipper = new Unzip((file) => {
      if (settled) {
        file.terminate();
        return;
      }
      if (file.name !== "manifest.json" && !IMAGE_PATH.test(file.name)) {
        fail(new StorageArchiveError("The archive contains an invalid path."));
        file.terminate();
        return;
      }
      if (seenPaths.size >= MAX_ARCHIVE_ENTRIES) {
        fail(new StorageArchiveError("The archive has too many entries."));
        file.terminate();
        return;
      }
      if (seenPaths.has(file.name) || file.originalSize === 0) {
        fail(
          new StorageArchiveError(
            "The archive contains duplicate or empty entries.",
          ),
        );
        file.terminate();
        return;
      }
      seenPaths.add(file.name);
      if (
        file.originalSize !== undefined &&
        file.originalSize > MAX_EXPANDED_BYTES - expandedBytes
      ) {
        fail(
          new StorageArchiveError(
            "The archive expands beyond the import limit.",
          ),
        );
        file.terminate();
        return;
      }

      pendingFiles += 1;
      activeFiles.add(file);
      const chunks: Uint8Array[] = [];
      let fileBytes = 0;
      file.ondata = (error, chunk, final) => {
        if (settled) {
          return;
        }
        if (error) {
          fail(error);
          file.terminate();
          return;
        }
        if (chunk.length > MAX_EXPANDED_BYTES - expandedBytes) {
          fail(
            new StorageArchiveError(
              "The archive expands beyond the import limit.",
            ),
          );
          file.terminate();
          return;
        }

        chunks.push(chunk.slice());
        fileBytes += chunk.length;
        expandedBytes += chunk.length;
        if (final) {
          files.set(file.name, concatenate(chunks, fileBytes));
          pendingFiles -= 1;
          activeFiles.delete(file);
          completeIfReady();
        }
      };

      try {
        file.start();
      } catch (error) {
        fail(error);
      }
    });

    unzipper.register(UnzipPassThrough);
    unzipper.register(UnzipInflate);
    try {
      unzipper.push(data, true);
      pushFinished = true;
      completeIfReady();
    } catch (error) {
      fail(error);
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > 64) {
    return false;
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item, depth + 1));
  }
  return (
    isRecord(value) &&
    Object.values(value).every((item) => isJsonValue(item, depth + 1))
  );
}

function parseDate(value: unknown, field: string): Date {
  if (typeof value !== "string") {
    throw new StorageArchiveError(`The archive has an invalid ${field}.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new StorageArchiveError(`The archive has an invalid ${field}.`);
  }
  return date;
}

function parseJob(value: unknown): StoredJob {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "originalId",
      "restoredId",
      "thumbId",
      "report",
      "plan",
      "appliedMethods",
      "skippedMethods",
      "warnings",
      "processingTimeMs",
      "dimensions",
      "settings",
      "createdAt",
    ]) ||
    !isIdentifier(value.id) ||
    !isIdentifier(value.originalId) ||
    !(isIdentifier(value.restoredId) || value.restoredId === null) ||
    !isIdentifier(value.thumbId) ||
    !(value.report === null || isJsonValue(value.report)) ||
    !(value.plan === null || isJsonValue(value.plan)) ||
    !Array.isArray(value.appliedMethods) ||
    !value.appliedMethods.every((method) => typeof method === "string") ||
    !Array.isArray(value.skippedMethods) ||
    !value.skippedMethods.every((method) => typeof method === "string") ||
    !Array.isArray(value.warnings) ||
    !value.warnings.every((warning) => typeof warning === "string") ||
    !(
      value.processingTimeMs === null ||
      (typeof value.processingTimeMs === "number" &&
        Number.isFinite(value.processingTimeMs) &&
        value.processingTimeMs >= 0)
    ) ||
    !(value.dimensions === null || isJsonObject(value.dimensions)) ||
    !isJsonObject(value.settings)
  ) {
    throw new StorageArchiveError(
      "The archive contains an invalid job record.",
    );
  }

  const dimensions = value.dimensions;
  const settings = value.settings;
  return {
    id: value.id,
    originalId: value.originalId,
    restoredId: value.restoredId,
    thumbId: value.thumbId,
    report: value.report,
    plan: value.plan,
    appliedMethods: value.appliedMethods,
    skippedMethods: value.skippedMethods,
    warnings: value.warnings,
    processingTimeMs: value.processingTimeMs,
    dimensions,
    settings,
    createdAt: parseDate(value.createdAt, "job timestamp"),
  };
}

async function parseImage(
  value: unknown,
  files: Map<string, Uint8Array>,
): Promise<StoredImage> {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["id", "kind", "createdAt", "mimeType", "path"]) ||
    !isIdentifier(value.id) ||
    !isImageKind(value.kind) ||
    typeof value.path !== "string" ||
    value.path !== `images/${value.id}.blob` ||
    typeof value.mimeType !== "string" ||
    value.mimeType.length > 127 ||
    containsControlCharacter(value.mimeType)
  ) {
    throw new StorageArchiveError(
      "The archive contains invalid image metadata.",
    );
  }
  const pathMatch = IMAGE_PATH.exec(value.path);
  const bytes = files.get(value.path);
  if (!pathMatch || pathMatch[1] !== value.id || !bytes) {
    throw new StorageArchiveError("An image file is missing from the archive.");
  }

  const imageBlob = new Blob([copyToArrayBuffer(bytes)], {
    type: value.mimeType,
  });
  let validatedHeader;
  try {
    validatedHeader = await validateFile(imageBlob);
  } catch (error) {
    if (error instanceof ImageValidationError) {
      throw new StorageArchiveError(
        `Image ${value.id} failed image validation: ${error.message}`,
        { cause: error },
      );
    }
    throw error;
  }
  if (
    value.kind === "thumbnail" &&
    Math.max(validatedHeader.width, validatedHeader.height) > 256
  ) {
    throw new StorageArchiveError(
      `Thumbnail ${value.id} exceeds the 256-pixel image limit.`,
    );
  }

  return {
    id: value.id,
    kind: value.kind,
    blob: new Blob([copyToArrayBuffer(bytes)], { type: validatedHeader.mime }),
    createdAt: parseDate(value.createdAt, "image timestamp"),
  };
}

async function parseManifest(
  value: unknown,
  files: Map<string, Uint8Array>,
): Promise<ParsedHistoryArchive> {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["format", "version", "images", "jobs"]) ||
    value.format !== ARCHIVE_FORMAT ||
    value.version !== ARCHIVE_VERSION ||
    !Array.isArray(value.images) ||
    !Array.isArray(value.jobs)
  ) {
    throw new StorageArchiveError(
      "The history ZIP manifest is invalid or unsupported.",
    );
  }

  const images = await Promise.all(
    value.images.map((image) => parseImage(image, files)),
  );
  const jobs = value.jobs.map(parseJob);
  if (new Set(images.map((image) => image.id)).size !== images.length) {
    throw new StorageArchiveError("The archive contains duplicate image IDs.");
  }
  if (new Set(jobs.map((job) => job.id)).size !== jobs.length) {
    throw new StorageArchiveError("The archive contains duplicate job IDs.");
  }

  const imagesById = new Map(images.map((image) => [image.id, image]));
  const referencedImageIds = new Set<string>();
  for (const job of jobs) {
    const references = [
      [job.originalId, "original"],
      [job.thumbId, "thumbnail"],
      ...(job.restoredId === null ? [] : [[job.restoredId, "restored"]]),
    ] as const;
    for (const [imageId, expectedKind] of references) {
      if (
        imagesById.get(imageId)?.kind !== expectedKind ||
        referencedImageIds.has(imageId)
      ) {
        throw new StorageArchiveError(
          "The archive has inconsistent or shared image references.",
        );
      }
      referencedImageIds.add(imageId);
    }
  }
  if (referencedImageIds.size !== images.length) {
    throw new StorageArchiveError("The archive contains unreferenced images.");
  }

  const expectedPaths = new Set([
    "manifest.json",
    ...value.images.map((image) =>
      isRecord(image) && typeof image.path === "string" ? image.path : "",
    ),
  ]);
  if (
    files.size !== expectedPaths.size ||
    [...files.keys()].some((path) => !expectedPaths.has(path))
  ) {
    throw new StorageArchiveError("The archive contains unreferenced files.");
  }

  return { images, jobs };
}

export async function createHistoryZip(
  images: StoredImage[],
  jobs: StoredJob[],
): Promise<Blob> {
  const imagePaths = new Map<string, string>();
  const manifestImages: ExportManifest["images"] = [];
  const entries: Record<string, Uint8Array> = Object.create(null) as Record<
    string,
    Uint8Array
  >;
  let contentBytes = 0;

  for (const image of images) {
    const path = `images/${image.id}.blob`;
    if (!IMAGE_PATH.test(path)) {
      throw new StorageArchiveError("An image has an invalid storage ID.");
    }
    if (image.blob.size > MAX_ARCHIVE_BYTES - contentBytes) {
      throw new StorageArchiveError(
        "The history ZIP exceeds the 256 MiB export limit.",
      );
    }
    contentBytes += image.blob.size;
    imagePaths.set(image.id, path);
    manifestImages.push({
      id: image.id,
      kind: image.kind,
      createdAt: image.createdAt.toISOString(),
      mimeType: image.blob.type,
      path,
    });
    entries[path] = new Uint8Array(await image.blob.arrayBuffer());
  }

  const manifestJobs: ExportManifestJob[] = jobs.map((job) => ({
    ...job,
    createdAt: job.createdAt.toISOString(),
  }));
  for (const job of jobs) {
    if (
      !imagePaths.has(job.originalId) ||
      !imagePaths.has(job.thumbId) ||
      (job.restoredId !== null && !imagePaths.has(job.restoredId))
    ) {
      throw new StorageArchiveError(
        "A job references an image that is missing.",
      );
    }
  }

  const manifest: ExportManifest = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    images: manifestImages,
    jobs: manifestJobs,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  if (manifestBytes.byteLength > MAX_ARCHIVE_BYTES - contentBytes) {
    throw new StorageArchiveError(
      "The history ZIP exceeds the 256 MiB export limit.",
    );
  }
  entries["manifest.json"] = manifestBytes;

  return new Promise((resolve, reject) => {
    zip(entries, { level: 0 }, (error, data) => {
      if (error) {
        reject(
          new StorageArchiveError("The history ZIP could not be created.", {
            cause: error,
          }),
        );
        return;
      }
      if (data.byteLength > MAX_ARCHIVE_BYTES) {
        reject(
          new StorageArchiveError(
            "The history ZIP exceeds the 256 MiB export limit.",
          ),
        );
        return;
      }
      resolve(new Blob([data], { type: "application/zip" }));
    });
  });
}

export async function readHistoryZip(
  blob: Blob,
): Promise<ParsedHistoryArchive> {
  if (blob.size > MAX_ARCHIVE_BYTES) {
    throw new StorageArchiveError(
      "The history ZIP exceeds the 256 MiB import limit.",
    );
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await blob.arrayBuffer());
  } catch (error) {
    throw new StorageArchiveError("The history ZIP could not be read.", {
      cause: error,
    });
  }

  const files = await unzipEntries(bytes);
  const manifestBytes = files.get("manifest.json");
  if (!manifestBytes) {
    throw new StorageArchiveError("The history ZIP has no manifest.");
  }

  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  } catch (error) {
    throw new StorageArchiveError(
      "The history ZIP manifest is not valid JSON.",
      {
        cause: error,
      },
    );
  }

  return parseManifest(manifest, files);
}
