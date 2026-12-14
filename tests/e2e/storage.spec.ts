import { expect, test } from "@playwright/test";

test("creates a local PNG thumbnail within the 256-pixel bound", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4174/");
  const result = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 300;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("A 2D context is required for the thumbnail fixture.");
    }
    context.fillStyle = "#4872a4";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const source = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("The source image could not be encoded."));
        }
      }, "image/png");
    });

    const moduleUrl = new URL("/src/lib/storage/thumbnail.ts", location.href)
      .href;
    const module = await import(/* @vite-ignore */ moduleUrl);
    const createThumbnail = module.createThumbnail as (
      image: Blob,
    ) => Promise<Blob>;
    const thumbnail = await createThumbnail(source);
    const bitmap = await createImageBitmap(thumbnail);
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();

    return {
      type: thumbnail.type,
      size: thumbnail.size,
      ...dimensions,
      sourceSize: source.size,
    };
  });

  expect(result).toMatchObject({
    type: "image/png",
    width: 256,
    height: 128,
  });
  expect(result.size).toBeGreaterThan(0);
  expect(result.sourceSize).toBeGreaterThan(0);
});

test("persists images through reload and deletes blobs with their job", async ({
  page,
}, testInfo) => {
  // Playwright's ephemeral WebKit context cannot persist Blob/File in IndexedDB.
  test.skip(
    testInfo.project.name === "webkit",
    "Playwright WebKit uses an ephemeral context that cannot store Blob values in IndexedDB.",
  );
  await page.goto("http://127.0.0.1:4174/");
  const saved = await page.evaluate(async () => {
    const moduleUrl = new URL("/src/lib/storage/index.ts", location.href).href;
    const module = await import(/* @vite-ignore */ moduleUrl);
    const createStorageService = module.createStorageService as (
      name: string,
    ) => {
      saveJob(input: { original: Blob; restored: Blob }): Promise<{
        id: string;
        originalId: string;
        restoredId: string | null;
        thumbId: string;
      }>;
      close(): void;
    };
    const databaseName = `storage-browser-${crypto.randomUUID()}`;
    const service = createStorageService(databaseName);
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 300;
    const context = canvas.getContext("2d");
    if (!context) {
      service.close();
      throw new Error("A 2D context is required for the storage fixture.");
    }
    context.fillStyle = "#4872a4";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const original = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("The source image could not be encoded."));
        }
      }, "image/png");
    });

    try {
      const job = await service.saveJob({ original, restored: original });
      return {
        databaseName,
        jobId: job.id,
        originalId: job.originalId,
        restoredId: job.restoredId,
        thumbId: job.thumbId,
      };
    } finally {
      service.close();
    }
  });

  await page.reload();
  const result = await page.evaluate(async (savedJob) => {
    const moduleUrl = new URL("/src/lib/storage/index.ts", location.href).href;
    const module = await import(/* @vite-ignore */ moduleUrl);
    const createStorageService = module.createStorageService as (
      name: string,
    ) => {
      getJob(id: string): Promise<
        | {
            id: string;
            originalId: string;
            restoredId: string | null;
            thumbId: string;
          }
        | undefined
      >;
      getImage(id: string): Promise<{ blob: Blob; kind: string } | undefined>;
      listJobs(): Promise<{
        jobs: Array<{
          id: string;
          originalId: string;
          restoredId: string | null;
          thumbId: string;
        }>;
        total: number;
      }>;
      exportHistoryZip(): Promise<Blob>;
      clearAll(): Promise<void>;
      importHistoryZip(archive: Blob): Promise<number>;
      deleteJob(id: string): Promise<boolean>;
      close(): void;
    };
    const service = createStorageService(savedJob.databaseName);
    try {
      const persistedJob = await service.getJob(savedJob.jobId);
      if (!persistedJob) {
        throw new Error("The saved job did not survive the page reload.");
      }
      const [original, restored, thumbnail] = await Promise.all([
        service.getImage(savedJob.originalId),
        service.getImage(savedJob.restoredId ?? ""),
        service.getImage(savedJob.thumbId),
      ]);
      if (!original || !restored || !thumbnail) {
        throw new Error("A saved image Blob did not survive the page reload.");
      }

      const [originalBitmap, restoredBitmap, thumbnailBitmap] =
        await Promise.all([
          createImageBitmap(original.blob),
          createImageBitmap(restored.blob),
          createImageBitmap(thumbnail.blob),
        ]);
      const imageDimensions = {
        original: [originalBitmap.width, originalBitmap.height],
        restored: [restoredBitmap.width, restoredBitmap.height],
        thumbnail: [thumbnailBitmap.width, thumbnailBitmap.height],
      };
      originalBitmap.close();
      restoredBitmap.close();
      thumbnailBitmap.close();

      const archive = await service.exportHistoryZip();
      await service.clearAll();
      const importedCount = await service.importHistoryZip(archive);
      const importedJobs = await service.listJobs();
      const importedJob = importedJobs.jobs[0];
      if (!importedJob) {
        throw new Error("The exported job did not import.");
      }
      const deleted = await service.deleteJob(importedJob.id);
      const remainingImages = await Promise.all([
        service.getImage(importedJob.originalId),
        service.getImage(importedJob.restoredId ?? ""),
        service.getImage(importedJob.thumbId),
      ]);
      return {
        imageDimensions,
        importedCount,
        importedTotal: importedJobs.total,
        importedIdChanged: importedJob.id !== savedJob.jobId,
        deleted,
        remainingJobs: (await service.listJobs()).total,
        remainingImages: remainingImages.filter(Boolean).length,
      };
    } finally {
      service.close();
    }
  }, saved);

  expect(result).toEqual({
    imageDimensions: {
      original: [600, 300],
      restored: [600, 300],
      thumbnail: [256, 128],
    },
    importedCount: 1,
    importedTotal: 1,
    importedIdChanged: true,
    deleted: true,
    remainingJobs: 0,
    remainingImages: 0,
  });
});
