import { StorageDatabase, DEFAULT_DATABASE_NAME } from "./database";
import { readHistoryZip, createHistoryZip } from "./archive";
import { validateFile } from "../decoding/validateFile";
import {
  StorageApiUnavailableError,
  StorageArchiveError,
  StorageQuotaError,
} from "./errors";
import { createThumbnail } from "./thumbnail";
import type {
  JsonValue,
  ListedJobs,
  ListJobsOptions,
  SaveJobInput,
  StorageUsage,
  StoredImage,
  StoredJob,
  StoredPreference,
} from "./types";

export interface StorageService {
  saveJob(input: SaveJobInput): Promise<StoredJob>;
  getJob(id: string): Promise<StoredJob | undefined>;
  getImage(id: string): Promise<StoredImage | undefined>;
  listJobs(options?: ListJobsOptions): Promise<ListedJobs>;
  deleteJob(id: string): Promise<boolean>;
  clearAll(): Promise<void>;
  getPreference(key: string): Promise<JsonValue | undefined>;
  setPreference(key: string, value: JsonValue): Promise<void>;
  deletePreference(key: string): Promise<void>;
  getUsage(): Promise<StorageUsage>;
  requestPersistence(): Promise<boolean>;
  exportHistoryZip(): Promise<Blob>;
  importHistoryZip(blob: Blob): Promise<number>;
  close(): void;
}

function createId(): string {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.randomUUID !== "function"
  ) {
    throw new StorageApiUnavailableError(
      "Secure random IDs are unavailable in this browser.",
    );
  }
  return crypto.randomUUID();
}

function isQuotaExceeded(error: unknown): boolean {
  const visited = new Set<object>();
  const pending: unknown[] = [error];
  for (let index = 0; index < pending.length && index < 32; index += 1) {
    const current = pending[index];
    if (
      typeof current !== "object" ||
      current === null ||
      visited.has(current)
    ) {
      continue;
    }
    visited.add(current);
    const properties = current as Record<string, unknown>;
    if (properties.name === "QuotaExceededError") {
      return true;
    }
    for (const key of ["inner", "cause", "failures"] as const) {
      if (!(key in properties)) {
        continue;
      }
      const nested = properties[key];
      if (Array.isArray(nested)) {
        pending.push(...nested);
      } else {
        pending.push(nested);
      }
    }
  }
  return false;
}

function rethrowWriteError(error: unknown): never {
  if (isQuotaExceeded(error)) {
    throw new StorageQuotaError({ cause: error });
  }
  throw error;
}

function validateJobInput(input: SaveJobInput): Date {
  if (
    input.processingTimeMs !== undefined &&
    input.processingTimeMs !== null &&
    (!Number.isFinite(input.processingTimeMs) || input.processingTimeMs < 0)
  ) {
    throw new RangeError(
      "processingTimeMs must be a non-negative finite number.",
    );
  }

  const createdAt = input.createdAt ?? new Date();
  if (Number.isNaN(createdAt.getTime())) {
    throw new RangeError("createdAt must be a valid date.");
  }
  return createdAt;
}

export function createStorageService(
  databaseName = DEFAULT_DATABASE_NAME,
): StorageService {
  const db = new StorageDatabase(databaseName);

  async function saveJob(input: SaveJobInput): Promise<StoredJob> {
    const createdAt = validateJobInput(input);
    await validateFile(input.original);
    if (input.restored) {
      await validateFile(input.restored);
    }
    const thumbnailBlob = await createThumbnail(input.original);
    const job: StoredJob = {
      id: createId(),
      originalId: createId(),
      restoredId: input.restored ? createId() : null,
      thumbId: createId(),
      report: input.report ?? null,
      plan: input.plan ?? null,
      appliedMethods: [...(input.appliedMethods ?? [])],
      skippedMethods: [...(input.skippedMethods ?? [])],
      warnings: [...(input.warnings ?? [])],
      processingTimeMs: input.processingTimeMs ?? null,
      dimensions: input.dimensions ?? null,
      settings: input.settings ?? {},
      createdAt,
    };
    const images: StoredImage[] = [
      {
        id: job.originalId,
        blob: input.original,
        kind: "original",
        createdAt,
      },
      {
        id: job.thumbId,
        blob: thumbnailBlob,
        kind: "thumbnail",
        createdAt,
      },
    ];
    if (input.restored && job.restoredId) {
      images.push({
        id: job.restoredId,
        blob: input.restored,
        kind: "restored",
        createdAt,
      });
    }

    try {
      await db.transaction("rw", db.images, db.jobs, async () => {
        await db.images.bulkAdd(images);
        await db.jobs.add(job);
      });
    } catch (error) {
      rethrowWriteError(error);
    }
    return job;
  }

  async function getJob(id: string): Promise<StoredJob | undefined> {
    return db.jobs.get(id);
  }

  async function getImage(id: string): Promise<StoredImage | undefined> {
    return db.images.get(id);
  }

  async function listJobs(options: ListJobsOptions = {}): Promise<ListedJobs> {
    const page = options.page ?? 1;
    const pageSize = options.pageSize ?? 20;
    if (!Number.isSafeInteger(page) || page < 1) {
      throw new RangeError("page must be a positive integer.");
    }
    if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
      throw new RangeError("pageSize must be a positive integer.");
    }

    const [total, jobs] = await Promise.all([
      db.jobs.count(),
      db.jobs
        .orderBy("createdAt")
        .reverse()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .toArray(),
    ]);
    return { jobs, total, page, pageSize };
  }

  async function deleteJob(id: string): Promise<boolean> {
    try {
      return await db.transaction("rw", db.images, db.jobs, async () => {
        const job = await db.jobs.get(id);
        if (!job) {
          return false;
        }

        await db.jobs.delete(id);
        const imageIds = [job.originalId, job.thumbId];
        if (job.restoredId) {
          imageIds.push(job.restoredId);
        }
        await db.images.bulkDelete(imageIds);
        return true;
      });
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async function clearAll(): Promise<void> {
    try {
      await db.transaction("rw", db.images, db.jobs, db.prefs, async () => {
        await db.images.clear();
        await db.jobs.clear();
        await db.prefs.clear();
      });
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async function getPreference(key: string): Promise<JsonValue | undefined> {
    const preference = await db.prefs.get(key);
    return preference?.value;
  }

  async function setPreference(key: string, value: JsonValue): Promise<void> {
    try {
      await db.prefs.put({ key, value } satisfies StoredPreference);
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async function deletePreference(key: string): Promise<void> {
    try {
      await db.prefs.delete(key);
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async function getUsage(): Promise<StorageUsage> {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
      throw new StorageApiUnavailableError(
        "Browser storage usage estimates are unavailable.",
      );
    }
    const estimate = await navigator.storage.estimate();
    return {
      usage: estimate.usage ?? null,
      quota: estimate.quota ?? null,
    };
  }

  async function requestPersistence(): Promise<boolean> {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) {
      return false;
    }
    return navigator.storage.persist();
  }

  async function exportHistoryZip(): Promise<Blob> {
    const { images, jobs } = await db.transaction(
      "r",
      db.images,
      db.jobs,
      async () => ({
        images: await db.images.toArray(),
        jobs: await db.jobs.toArray(),
      }),
    );
    return createHistoryZip(images, jobs);
  }

  async function importHistoryZip(blob: Blob): Promise<number> {
    const archive = await readHistoryZip(blob);
    const imageIdMap = new Map(
      archive.images.map((image) => [image.id, createId()]),
    );
    const importedImages = archive.images.map((image) => ({
      ...image,
      id: imageIdMap.get(image.id) ?? createId(),
    }));
    const importedJobs = archive.jobs.map((job) => {
      const originalId = imageIdMap.get(job.originalId);
      const thumbId = imageIdMap.get(job.thumbId);
      const restoredId =
        job.restoredId === null ? null : imageIdMap.get(job.restoredId);
      if (!originalId || !thumbId || (job.restoredId !== null && !restoredId)) {
        throw new StorageArchiveError(
          "The history archive contains a broken image reference.",
        );
      }
      return {
        ...job,
        id: createId(),
        originalId,
        thumbId,
        restoredId: restoredId ?? null,
      };
    });

    try {
      await db.transaction("rw", db.images, db.jobs, async () => {
        if (importedImages.length > 0) {
          await db.images.bulkAdd(importedImages);
        }
        if (importedJobs.length > 0) {
          await db.jobs.bulkAdd(importedJobs);
        }
      });
    } catch (error) {
      rethrowWriteError(error);
    }
    return importedJobs.length;
  }

  return {
    saveJob,
    getJob,
    getImage,
    listJobs,
    deleteJob,
    clearAll,
    getPreference,
    setPreference,
    deletePreference,
    getUsage,
    requestPersistence,
    exportHistoryZip,
    importHistoryZip,
    close: () => db.close(),
  };
}

const defaultStorage = createStorageService();

export const {
  saveJob,
  getJob,
  getImage,
  listJobs,
  deleteJob,
  clearAll,
  getPreference,
  setPreference,
  deletePreference,
  getUsage,
  requestPersistence,
  exportHistoryZip,
  importHistoryZip,
} = defaultStorage;
