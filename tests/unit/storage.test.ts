import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IDBObjectStore } from "fake-indexeddb";
import { strToU8, unzipSync, zipSync, type Unzipped } from "fflate";
import { createStorageService } from "../../src/lib/storage";
import type { SaveJobInput } from "../../src/lib/storage";

interface TestManifest {
  format: string;
  version: number;
  images: Array<{
    id: string;
    kind: string;
    mimeType: string;
    path: string;
    createdAt: string;
  }>;
  jobs: Array<Record<string, unknown>>;
}

let databaseNumber = 0;
const services: ReturnType<typeof createStorageService>[] = [];

function makeService() {
  const service = createStorageService(`storage-test-${++databaseNumber}`);
  services.push(service);
  return service;
}

function pngHeader(width: number, height: number): Blob {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return new Blob([bytes], { type: "image/png" });
}

function stubThumbnailApis() {
  const bitmap = {
    width: 256,
    height: 128,
    close: vi.fn(),
  };
  const canvasSizes: Array<[number, number]> = [];
  const createBitmap = vi.fn().mockResolvedValue(bitmap);
  class TestOffscreenCanvas {
    constructor(
      readonly width: number,
      readonly height: number,
    ) {
      canvasSizes.push([width, height]);
    }

    getContext() {
      return { drawImage: vi.fn() };
    }

    async convertToBlob() {
      return pngHeader(256, 128);
    }
  }
  vi.stubGlobal("createImageBitmap", createBitmap);
  vi.stubGlobal("OffscreenCanvas", TestOffscreenCanvas);
  return { bitmap, canvasSizes, createBitmap };
}

function input(overrides: Partial<SaveJobInput> = {}): SaveJobInput {
  return {
    original: pngHeader(600, 300),
    restored: pngHeader(600, 300),
    report: { result: "complete" },
    plan: { methods: ["denoise"] },
    appliedMethods: ["denoise"],
    skippedMethods: [],
    warnings: [],
    processingTimeMs: 125,
    dimensions: { width: 600, height: 300 },
    settings: { strength: 0.5 },
    ...overrides,
  };
}

function parseTestManifest(files: Unzipped): TestManifest {
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) {
    throw new Error("The generated history archive has no manifest.");
  }
  const manifest: unknown = JSON.parse(new TextDecoder().decode(manifestBytes));
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !("images" in manifest) ||
    !Array.isArray(manifest.images) ||
    !("jobs" in manifest) ||
    !Array.isArray(manifest.jobs)
  ) {
    throw new Error("The generated history archive has an invalid manifest.");
  }
  return manifest as TestManifest;
}

function makeArchive(files: Unzipped): Blob {
  return new Blob([zipSync(files, { level: 0 })], {
    type: "application/zip",
  });
}

afterEach(() => {
  for (const service of services.splice(0)) {
    service.close();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("local image storage", () => {
  it("stores originals without exposing an image update API", async () => {
    const { canvasSizes, createBitmap } = stubThumbnailApis();
    const service = makeService();
    const original = pngHeader(600, 300);
    const job = await service.saveJob(input({ original }));
    const storedOriginal = await service.getImage(job.originalId);
    const thumbnail = await service.getImage(job.thumbId);

    expect(storedOriginal).toMatchObject({
      id: job.originalId,
      kind: "original",
      blob: original,
    });
    expect(thumbnail?.kind).toBe("thumbnail");
    expect(createBitmap).toHaveBeenCalledWith(original, {
      imageOrientation: "from-image",
      resizeWidth: 256,
      resizeHeight: 128,
    });
    expect(canvasSizes).toEqual([[256, 128]]);
    expect(service).not.toHaveProperty("updateImage");
    expect(service).not.toHaveProperty("updateOriginal");
  });

  it("lists newest jobs first and deletes a job and its images transactionally", async () => {
    stubThumbnailApis();
    const service = makeService();
    const first = await service.saveJob(
      input({ createdAt: new Date("2026-01-01T00:00:00Z") }),
    );
    const second = await service.saveJob(
      input({ createdAt: new Date("2026-01-02T00:00:00Z") }),
    );

    await expect(
      service.listJobs({ page: 1, pageSize: 1 }),
    ).resolves.toMatchObject({
      jobs: [{ id: second.id }],
      total: 2,
      page: 1,
      pageSize: 1,
    });

    const nativeDelete = IDBObjectStore.prototype.delete;
    const deleteSpy = vi
      .spyOn(IDBObjectStore.prototype, "delete")
      .mockImplementation(function (
        this: IDBObjectStore,
        key: IDBValidKey | IDBKeyRange,
      ) {
        if (this.name === "images") {
          throw new DOMException("Delete failed", "AbortError");
        }
        return nativeDelete.call(this, key);
      });
    await expect(service.deleteJob(first.id)).rejects.toMatchObject({
      name: "AbortError",
    });
    deleteSpy.mockRestore();
    await expect(service.getJob(first.id)).resolves.toMatchObject({
      id: first.id,
    });
    await expect(service.getImage(first.originalId)).resolves.toMatchObject({
      kind: "original",
    });

    await expect(service.deleteJob(first.id)).resolves.toBe(true);
    await expect(service.getJob(first.id)).resolves.toBeUndefined();
    await expect(service.getImage(first.originalId)).resolves.toBeUndefined();
    await expect(
      service.getImage(first.restoredId ?? ""),
    ).resolves.toBeUndefined();
    await expect(service.getImage(first.thumbId)).resolves.toBeUndefined();
    await expect(service.getJob(second.id)).resolves.toMatchObject({
      id: second.id,
    });
  });

  it("maps quota failures and preserves an existing job", async () => {
    stubThumbnailApis();
    const service = makeService();
    const existing = await service.saveJob(input());
    const originalAdd = IDBObjectStore.prototype.add;
    const addSpy = vi
      .spyOn(IDBObjectStore.prototype, "add")
      .mockImplementation(function (
        this: IDBObjectStore,
        value: unknown,
        key?: IDBValidKey,
      ) {
        if (this.name === "images") {
          throw new DOMException(
            "Storage quota exceeded",
            "QuotaExceededError",
          );
        }
        return originalAdd.call(this, value, key);
      });

    await expect(service.saveJob(input())).rejects.toMatchObject({
      name: "StorageQuotaError",
      message: expect.stringContaining("Browser storage is full"),
    });
    addSpy.mockRestore();

    await expect(service.getJob(existing.id)).resolves.toMatchObject({
      id: existing.id,
    });
    await expect(service.getImage(existing.originalId)).resolves.toMatchObject({
      kind: "original",
    });
    await expect(service.listJobs()).resolves.toMatchObject({
      jobs: [{ id: existing.id }],
      total: 1,
    });
  });

  it("exports and imports a ZIP history without overwriting existing IDs", async () => {
    stubThumbnailApis();
    const service = makeService();
    const existing = await service.saveJob(input());
    const archive = await service.exportHistoryZip();
    await service.clearAll();

    await expect(service.importHistoryZip(archive)).resolves.toBe(1);
    const imported = await service.listJobs();
    expect(imported.jobs).toHaveLength(1);
    expect(imported.jobs[0]?.id).not.toBe(existing.id);

    const importedJob = imported.jobs[0];
    if (!importedJob) {
      throw new Error("The imported job was not stored.");
    }
    await expect(
      service.getImage(importedJob.originalId),
    ).resolves.toMatchObject({
      kind: "original",
      blob: expect.objectContaining({ type: "image/png" }),
    });
    await expect(
      service.getImage(importedJob.restoredId ?? ""),
    ).resolves.toMatchObject({
      kind: "restored",
    });
    await expect(service.getImage(importedJob.thumbId)).resolves.toMatchObject({
      kind: "thumbnail",
    });
    expect(importedJob.report).toEqual({ result: "complete" });

    await service.clearAll();
    const emptyHistory = await service.exportHistoryZip();
    await expect(service.importHistoryZip(emptyHistory)).resolves.toBe(0);
  });

  it("rejects invalid archive images and metadata without changing existing history", async () => {
    stubThumbnailApis();
    const service = makeService();
    const existing = await service.saveJob(input());
    const validArchive = await service.exportHistoryZip();
    const imageFiles = unzipSync(
      new Uint8Array(await validArchive.arrayBuffer()),
    );
    const imageManifest = parseTestManifest(imageFiles);
    const originalMetadata = imageManifest.images.find(
      (image) => image.kind === "original",
    );
    if (!originalMetadata) {
      throw new Error("The generated history archive has no original image.");
    }

    imageManifest.images = imageManifest.images.map((image) =>
      image.id === originalMetadata.id
        ? { ...image, mimeType: "text/plain" }
        : image,
    );
    imageFiles[originalMetadata.path] = strToU8("renamed text file");
    imageFiles["manifest.json"] = strToU8(JSON.stringify(imageManifest));
    await expect(
      service.importHistoryZip(makeArchive(imageFiles)),
    ).rejects.toMatchObject({
      name: "StorageArchiveError",
      message: expect.stringContaining("failed image validation"),
    });

    const metadataFiles = unzipSync(
      new Uint8Array(await validArchive.arrayBuffer()),
    );
    const invalidMetadata = parseTestManifest(metadataFiles);
    const firstJob = invalidMetadata.jobs[0];
    if (!firstJob) {
      throw new Error("The generated history archive has no job.");
    }
    firstJob.processingTimeMs = "not-a-number";
    metadataFiles["manifest.json"] = strToU8(JSON.stringify(invalidMetadata));
    await expect(
      service.importHistoryZip(makeArchive(metadataFiles)),
    ).rejects.toMatchObject({
      name: "StorageArchiveError",
      message: expect.stringContaining("invalid job record"),
    });

    await expect(service.listJobs()).resolves.toMatchObject({
      jobs: [{ id: existing.id }],
      total: 1,
    });
    await expect(service.getImage(existing.originalId)).resolves.toMatchObject({
      kind: "original",
    });
  });

  it("reads usage and requests persistence only through their explicit APIs", async () => {
    const service = makeService();
    const estimate = vi.fn().mockResolvedValue({ usage: 120, quota: 1000 });
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("navigator", {
      storage: { estimate, persist },
    });

    await expect(service.getUsage()).resolves.toEqual({
      usage: 120,
      quota: 1000,
    });
    expect(estimate).toHaveBeenCalledOnce();
    expect(persist).not.toHaveBeenCalled();

    await expect(service.requestPersistence()).resolves.toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });
});
