import { clahe } from "../lib/restoration/clahe";
import { denoise } from "../lib/restoration/denoise";
import {
  createOpenCvAdapter,
  type OpenCvRuntime,
} from "../lib/restoration/opencvAdapter";
import type { PixelImage } from "../lib/restoration/types";

interface VerificationWorkerScope {
  readonly location: { origin: string };
  onmessage: ((event: MessageEvent<{ type: "verify" }>) => void) | null;
  postMessage(message: VerificationResponse): void;
}

interface OpenCvFactoryModule {
  default: (options: {
    locateFile: (path: string, prefix: string) => string;
  }) => Promise<OpenCvRuntime>;
}

type VerificationResponse =
  | {
      ok: true;
      claheWidth: number;
      claheHeight: number;
      nlmWidth: number;
      nlmHeight: number;
      nlmAvailable: boolean;
      claheChanged: boolean;
      claheValid: boolean;
      grayscaleNlmChanged: boolean;
      grayscaleNlmValid: boolean;
      coloredNlmChanged: boolean;
      coloredNlmValid: boolean;
      nlmChanged: boolean;
      nlmValid: boolean;
      claheDurationMs: number;
      nlmBindingsDurationMs: number;
      nlmDurationMs: number;
    }
  | { ok: false; error: string };

const workerScope = globalThis as unknown as VerificationWorkerScope;

function isOpenCvFactoryModule(value: unknown): value is OpenCvFactoryModule {
  return (
    typeof value === "object" &&
    value !== null &&
    "default" in value &&
    typeof value.default === "function"
  );
}

function describeError(error: unknown): string {
  if (error instanceof AggregateError) {
    return Array.from(error.errors, describeError).join("; ");
  }
  if (error instanceof Error) {
    return error.stack ?? error.message;
  }
  return String(error);
}

function makeNoisyFixture(): PixelImage {
  const width = 32;
  const height = 32;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 0x5eed1234;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = ((seed >>> 24) - 128) * 0.45;
      const value = Math.max(
        0,
        Math.min(255, Math.round(100 + x + y / 2 + noise)),
      );
      data[offset] = value;
      data[offset + 1] = Math.max(
        0,
        Math.min(255, Math.round(value + noise * 0.18)),
      );
      data[offset + 2] = Math.max(
        0,
        Math.min(255, Math.round(value - noise * 0.18)),
      );
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}

function imagesDiffer(first: PixelImage, second: PixelImage): boolean {
  return (
    first.width !== second.width ||
    first.height !== second.height ||
    first.data.some((value, index) => value !== second.data[index])
  );
}

function isValidImage(image: PixelImage): boolean {
  return (
    Number.isInteger(image.width) &&
    Number.isInteger(image.height) &&
    image.width > 0 &&
    image.height > 0 &&
    image.data.length === image.width * image.height * 4 &&
    image.data.every(
      (value) => Number.isFinite(value) && value >= 0 && value <= 255,
    )
  );
}

workerScope.onmessage = async (event) => {
  if (event.data.type !== "verify") {
    return;
  }

  let stage = "OpenCV.js module loading";
  try {
    const moduleUrl = `${workerScope.location.origin}/vendor/opencv/opencv.js`;
    const loadedModule: unknown = await import(/* @vite-ignore */ moduleUrl);
    if (!isOpenCvFactoryModule(loadedModule)) {
      throw new Error("OpenCV.js did not export an Emscripten module factory.");
    }
    const cv = await loadedModule.default({
      locateFile: (path) =>
        path.endsWith(".wasm")
          ? `${workerScope.location.origin}/vendor/opencv/opencv_js.wasm`
          : path,
    });

    const adapter = createOpenCvAdapter(cv);
    if (!adapter.nlmAvailable) {
      throw new Error("The custom build did not expose NLM denoising.");
    }
    const fixture = makeNoisyFixture();
    stage = "NLM binding verification";
    const nlmBindingsStart = performance.now();
    const nlmBindings = adapter.verifyNlmBindings(fixture);
    const nlmBindingsDurationMs = performance.now() - nlmBindingsStart;
    stage = "CLAHE execution";
    const claheStart = performance.now();
    const claheResult = clahe(
      fixture,
      { clipLimit: 2, tileGridWidth: 4, tileGridHeight: 4 },
      adapter,
    ).image;
    const claheDurationMs = performance.now() - claheStart;
    stage = "NLM denoising";
    const nlmStart = performance.now();
    const nlmResult = denoise(
      fixture,
      { method: "nlm", strength: 0.5 },
      adapter,
    ).image;
    const nlmDurationMs = performance.now() - nlmStart;

    workerScope.postMessage({
      ok: true,
      claheWidth: claheResult.width,
      claheHeight: claheResult.height,
      nlmWidth: nlmResult.width,
      nlmHeight: nlmResult.height,
      nlmAvailable: adapter.nlmAvailable,
      claheChanged: imagesDiffer(fixture, claheResult),
      claheValid: isValidImage(claheResult),
      grayscaleNlmChanged: nlmBindings.grayscaleChanged,
      grayscaleNlmValid: nlmBindings.grayscaleValid,
      coloredNlmChanged: nlmBindings.coloredChanged,
      coloredNlmValid: nlmBindings.coloredValid,
      nlmChanged: imagesDiffer(fixture, nlmResult),
      nlmValid: isValidImage(nlmResult),
      claheDurationMs,
      nlmBindingsDurationMs,
      nlmDurationMs,
    });
  } catch (error) {
    workerScope.postMessage({
      ok: false,
      error: `${stage}: ${describeError(error)}`,
    });
  }
};
