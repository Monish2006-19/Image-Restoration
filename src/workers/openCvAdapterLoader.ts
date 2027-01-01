import {
  createOpenCvAdapter,
  type OpenCvRuntime,
} from "../lib/restoration/opencvAdapter";
import type { OpenCvAdapter } from "../lib/restoration/types";

interface OpenCvFactoryModule {
  default: (options: {
    locateFile: (path: string, prefix: string) => string;
  }) => Promise<OpenCvRuntime>;
}

function isOpenCvFactoryModule(value: unknown): value is OpenCvFactoryModule {
  return (
    typeof value === "object" &&
    value !== null &&
    "default" in value &&
    typeof value.default === "function"
  );
}

export async function loadOpenCvAdapter(): Promise<OpenCvAdapter> {
  const origin = globalThis.location.origin;
  const moduleUrl = `${origin}/vendor/opencv/opencv.js`;
  const loadedModule: unknown = await import(/* @vite-ignore */ moduleUrl);
  if (!isOpenCvFactoryModule(loadedModule)) {
    throw new Error("OpenCV.js did not export an Emscripten module factory.");
  }

  const runtime = await loadedModule.default({
    locateFile: (path) =>
      path.endsWith(".wasm") ? `${origin}/vendor/opencv/opencv_js.wasm` : path,
  });
  return createOpenCvAdapter(runtime);
}
