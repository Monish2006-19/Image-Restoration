interface GpuAdapterLike {
  limits?: {
    maxBufferSize?: number;
    maxStorageBufferBindingSize?: number;
  };
  features?: {
    has(feature: string): boolean;
  };
}

interface NavigatorWithOptionalCapabilities {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  storage?: {
    persist?: () => Promise<boolean>;
    persisted?: () => Promise<boolean>;
  };
  gpu?: {
    requestAdapter?: () => Promise<GpuAdapterLike | null>;
  };
}

export interface Capabilities {
  webgpu: {
    available: boolean;
    maxBufferSize: number | null;
    maxStorageBufferBindingSize: number | null;
    shaderF16: boolean;
  };
  wasm: boolean;
  wasmSimd: boolean;
  wasmThreads: boolean;
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
  indexedDB: boolean;
  offscreenCanvas: boolean;
  imageBitmapResize: boolean;
  storagePersistence: {
    supported: boolean;
    persisted: boolean;
  };
}

const EMPTY_WASM_MODULE: Uint8Array<ArrayBuffer> = Uint8Array.of(
  0x00,
  0x61,
  0x73,
  0x6d,
  0x01,
  0x00,
  0x00,
  0x00,
);

const WASM_SIMD_MODULE: Uint8Array<ArrayBuffer> = Uint8Array.of(
  0x00,
  0x61,
  0x73,
  0x6d,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x04,
  0x01,
  0x60,
  0x00,
  0x00,
  0x03,
  0x02,
  0x01,
  0x00,
  0x0a,
  0x09,
  0x01,
  0x07,
  0x00,
  0x41,
  0x00,
  0xfd,
  0x0f,
  0x1a,
  0x0b,
);

const unavailableWebGpu: Capabilities["webgpu"] = {
  available: false,
  maxBufferSize: null,
  maxStorageBufferBindingSize: null,
  shaderF16: false,
};

async function probeWebGpu(
  browserNavigator: NavigatorWithOptionalCapabilities | undefined,
): Promise<Capabilities["webgpu"]> {
  try {
    const gpu = browserNavigator?.gpu;
    if (typeof gpu?.requestAdapter !== "function") {
      return unavailableWebGpu;
    }

    const adapter = await gpu.requestAdapter();
    if (!adapter) {
      return unavailableWebGpu;
    }

    return {
      available: true,
      maxBufferSize: adapter.limits?.maxBufferSize ?? null,
      maxStorageBufferBindingSize:
        adapter.limits?.maxStorageBufferBindingSize ?? null,
      shaderF16: adapter.features?.has("shader-f16") ?? false,
    };
  } catch {
    return unavailableWebGpu;
  }
}

function probeWasm(moduleBytes: Uint8Array<ArrayBuffer>): boolean {
  try {
    return (
      typeof WebAssembly !== "undefined" && WebAssembly.validate(moduleBytes)
    );
  } catch {
    return false;
  }
}

function probeWasmThreads(): boolean {
  try {
    if (
      globalThis.crossOriginIsolated !== true ||
      typeof SharedArrayBuffer === "undefined"
    ) {
      return false;
    }

    const memory = new WebAssembly.Memory({
      initial: 1,
      maximum: 1,
      shared: true,
    });
    return memory.buffer instanceof SharedArrayBuffer;
  } catch {
    return false;
  }
}

function probeHardwareConcurrency(
  browserNavigator: NavigatorWithOptionalCapabilities | undefined,
): number | null {
  try {
    const value = browserNavigator?.hardwareConcurrency;
    return typeof value === "number" && Number.isFinite(value) && value > 0
      ? value
      : null;
  } catch {
    return null;
  }
}

function probeDeviceMemory(
  browserNavigator: NavigatorWithOptionalCapabilities | undefined,
): number | null {
  try {
    const value = browserNavigator?.deviceMemory;
    return typeof value === "number" && Number.isFinite(value) && value > 0
      ? value
      : null;
  } catch {
    return null;
  }
}

async function probeIndexedDB(): Promise<boolean> {
  try {
    const factory = globalThis.indexedDB;
    if (
      typeof factory?.open !== "function" ||
      typeof factory.deleteDatabase !== "function"
    ) {
      return false;
    }

    return await new Promise<boolean>((resolve) => {
      let completed = false;
      const finish = (available: boolean) => {
        if (!completed) {
          completed = true;
          resolve(available);
        }
      };

      try {
        const name = `__iir_capability_probe_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        const request = factory.open(name);
        request.onerror = () => finish(false);
        request.onblocked = () => finish(false);
        request.onsuccess = () => {
          try {
            request.result.close();
            const deletion = factory.deleteDatabase(name);
            deletion.onsuccess = () => finish(true);
            deletion.onerror = () => finish(true);
            deletion.onblocked = () => finish(true);
          } catch {
            finish(true);
          }
        };
      } catch {
        finish(false);
      }
    });
  } catch {
    return false;
  }
}

function probeOffscreenCanvas(): boolean {
  try {
    if (typeof OffscreenCanvas === "undefined") {
      return false;
    }

    const canvas = new OffscreenCanvas(1, 1);
    return canvas.getContext("2d") !== null;
  } catch {
    return false;
  }
}

function closeBitmap(bitmap: ImageBitmap): void {
  try {
    bitmap.close();
  } catch {
    return;
  }
}

function addImageBitmapSource(
  sources: ImageBitmapSource[],
  createSource: () => ImageBitmapSource,
): void {
  try {
    sources.push(createSource());
  } catch {
    return;
  }
}

async function probeImageBitmapResize(): Promise<boolean> {
  try {
    if (typeof createImageBitmap !== "function") {
      return false;
    }

    const sources: ImageBitmapSource[] = [];
    if (typeof ImageData !== "undefined") {
      addImageBitmapSource(sources, () => new ImageData(2, 2));
    }
    if (typeof OffscreenCanvas !== "undefined") {
      addImageBitmapSource(sources, () => new OffscreenCanvas(2, 2));
    }
    if (typeof document !== "undefined") {
      addImageBitmapSource(sources, () => {
        const canvas = document.createElement("canvas");
        canvas.width = 2;
        canvas.height = 2;
        return canvas;
      });
    }

    for (const source of sources) {
      let bitmap: ImageBitmap | undefined;
      try {
        bitmap = await createImageBitmap(source, {
          resizeWidth: 1,
          resizeHeight: 1,
        });
        if (bitmap.width === 1 && bitmap.height === 1) {
          return true;
        }
      } catch {
        continue;
      } finally {
        if (bitmap) {
          closeBitmap(bitmap);
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}

async function probeStoragePersistence(
  browserNavigator: NavigatorWithOptionalCapabilities | undefined,
): Promise<Capabilities["storagePersistence"]> {
  try {
    const storage = browserNavigator?.storage;
    const persisted = storage?.persisted;
    const supported =
      typeof storage?.persist === "function" && typeof persisted === "function";

    if (!supported) {
      return { supported: false, persisted: false };
    }

    return { supported: true, persisted: await persisted.call(storage) };
  } catch {
    return { supported: false, persisted: false };
  }
}

export async function detectCapabilities(): Promise<Capabilities> {
  let browserNavigator: NavigatorWithOptionalCapabilities | undefined;
  try {
    browserNavigator = globalThis.navigator as
      NavigatorWithOptionalCapabilities | undefined;
  } catch {
    browserNavigator = undefined;
  }

  const [
    webgpu,
    wasm,
    wasmSimd,
    wasmThreads,
    hardwareConcurrency,
    deviceMemory,
    indexedDB,
    offscreenCanvas,
    imageBitmapResize,
    storagePersistence,
  ] = await Promise.all([
    probeWebGpu(browserNavigator),
    Promise.resolve(probeWasm(EMPTY_WASM_MODULE)),
    Promise.resolve(probeWasm(WASM_SIMD_MODULE)),
    Promise.resolve(probeWasmThreads()),
    Promise.resolve(probeHardwareConcurrency(browserNavigator)),
    Promise.resolve(probeDeviceMemory(browserNavigator)),
    probeIndexedDB(),
    Promise.resolve(probeOffscreenCanvas()),
    probeImageBitmapResize(),
    probeStoragePersistence(browserNavigator),
  ]);

  return {
    webgpu,
    wasm,
    wasmSimd,
    wasmThreads,
    hardwareConcurrency,
    deviceMemory,
    indexedDB,
    offscreenCanvas,
    imageBitmapResize,
    storagePersistence,
  };
}
