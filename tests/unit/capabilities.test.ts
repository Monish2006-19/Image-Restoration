import { afterEach, describe, expect, it, vi } from "vitest";
import { detectCapabilities } from "../../src/lib/capabilities/capabilities";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("detectCapabilities", () => {
  it("reports probed browser capabilities and adapter limits", async () => {
    const adapter = {
      limits: {
        maxBufferSize: 4096,
        maxStorageBufferBindingSize: 2048,
      },
      features: new Set(["shader-f16"]),
    };
    const requestAdapter = vi.fn().mockResolvedValue(adapter);
    const bitmapClose = vi.fn(() => {
      throw new Error("bitmap cleanup failed");
    });
    const databaseClose = vi.fn();
    const openRequest = {} as IDBOpenDBRequest;
    const deletionRequest = {} as IDBOpenDBRequest;
    Object.defineProperty(openRequest, "result", {
      value: { close: databaseClose },
    });
    const indexedDb = {
      open: vi.fn(() => {
        queueMicrotask(() => {
          openRequest.onsuccess?.(
            new Event("success") as IDBVersionChangeEvent,
          );
        });
        return openRequest;
      }),
      deleteDatabase: vi.fn(() => {
        queueMicrotask(() => {
          deletionRequest.onsuccess?.(
            new Event("success") as IDBVersionChangeEvent,
          );
        });
        return deletionRequest;
      }),
    };

    vi.stubGlobal("navigator", {
      gpu: { requestAdapter },
      hardwareConcurrency: 8,
      deviceMemory: 4,
      storage: {
        persist: vi.fn(),
        persisted: vi.fn().mockResolvedValue(true),
      },
    });
    vi.stubGlobal("crossOriginIsolated", true);
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return {};
        }
      },
    );
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({
        width: 1,
        height: 1,
        close: bitmapClose,
      }),
    );
    vi.stubGlobal("indexedDB", indexedDb);

    const capabilities = await detectCapabilities();

    expect(requestAdapter).toHaveBeenCalledOnce();
    expect(capabilities.webgpu).toEqual({
      available: true,
      maxBufferSize: 4096,
      maxStorageBufferBindingSize: 2048,
      shaderF16: true,
    });
    expect(capabilities.wasm).toBe(true);
    expect(capabilities.wasmSimd).toBe(true);
    expect(capabilities.wasmThreads).toBe(true);
    expect(capabilities.hardwareConcurrency).toBe(8);
    expect(capabilities.deviceMemory).toBe(4);
    expect(capabilities.indexedDB).toBe(true);
    expect(indexedDb.open).toHaveBeenCalledOnce();
    expect(indexedDb.deleteDatabase).toHaveBeenCalledOnce();
    expect(databaseClose).toHaveBeenCalledOnce();
    expect(capabilities.offscreenCanvas).toBe(true);
    expect(capabilities.imageBitmapResize).toBe(true);
    expect(capabilities.storagePersistence).toEqual({
      supported: true,
      persisted: true,
    });
    expect(bitmapClose).toHaveBeenCalledOnce();
  });

  it("returns unavailable values when probes throw or are unsupported", async () => {
    vi.stubGlobal("navigator", {
      get gpu() {
        throw new Error("GPU probe failed");
      },
      get hardwareConcurrency() {
        throw new Error("hardware probe failed");
      },
      storage: {
        persist: vi.fn(),
        persisted: vi.fn().mockRejectedValue(new Error("storage probe failed")),
      },
    });
    vi.stubGlobal("crossOriginIsolated", false);
    vi.stubGlobal("OffscreenCanvas", undefined);
    vi.stubGlobal("createImageBitmap", undefined);
    vi.stubGlobal("indexedDB", undefined);

    const capabilities = await detectCapabilities();

    expect(capabilities.webgpu).toEqual({
      available: false,
      maxBufferSize: null,
      maxStorageBufferBindingSize: null,
      shaderF16: false,
    });
    expect(capabilities.wasmThreads).toBe(false);
    expect(capabilities.hardwareConcurrency).toBeNull();
    expect(capabilities.indexedDB).toBe(false);
    expect(capabilities.offscreenCanvas).toBe(false);
    expect(capabilities.imageBitmapResize).toBe(false);
    expect(capabilities.storagePersistence).toEqual({
      supported: false,
      persisted: false,
    });
  });

  it("reports WebGPU unavailable when no adapter is returned", async () => {
    const requestAdapter = vi.fn().mockResolvedValue(null);
    vi.stubGlobal("navigator", {
      gpu: { requestAdapter },
    });

    const capabilities = await detectCapabilities();

    expect(requestAdapter).toHaveBeenCalledOnce();
    expect(capabilities.webgpu).toEqual({
      available: false,
      maxBufferSize: null,
      maxStorageBufferBindingSize: null,
      shaderF16: false,
    });
  });
});
