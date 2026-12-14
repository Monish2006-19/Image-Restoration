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

function makeFixture(): PixelImage {
  const width = 32;
  const height = 32;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const noise = ((x * 17 + y * 31) % 23) - 11;
      const value = Math.max(0, Math.min(255, x * 6 + y * 2 + noise));
      data[offset] = value;
      data[offset + 1] = Math.max(0, Math.min(255, value + noise));
      data[offset + 2] = Math.max(0, Math.min(255, value - noise));
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}

workerScope.onmessage = async (event) => {
  if (event.data.type !== "verify") {
    return;
  }

  let stage = "OpenCV.js module loading";
  try {
    const moduleUrl = `${workerScope.location.origin}/opencv/opencv.js`;
    const loadedModule: unknown = await import(/* @vite-ignore */ moduleUrl);
    if (!isOpenCvFactoryModule(loadedModule)) {
      throw new Error("OpenCV.js did not export an Emscripten module factory.");
    }
    const cv = await loadedModule.default({
      locateFile: (path) =>
        path.endsWith(".wasm")
          ? `${workerScope.location.origin}/opencv/opencv_js.wasm`
          : path,
    });

    const adapter = createOpenCvAdapter(cv);
    if (!adapter.nlmAvailable) {
      throw new Error("The custom build did not expose NLM denoising.");
    }
    const fixture = makeFixture();
    stage = "NLM binding verification";
    adapter.verifyNlmBindings(fixture);
    stage = "CLAHE execution";
    const claheResult = clahe(
      fixture,
      { clipLimit: 2, tileGridWidth: 4, tileGridHeight: 4 },
      adapter,
    ).image;
    stage = "NLM denoising";
    const nlmResult = denoise(
      fixture,
      { method: "nlm", strength: 0.5 },
      adapter,
    ).image;

    workerScope.postMessage({
      ok: true,
      claheWidth: claheResult.width,
      claheHeight: claheResult.height,
      nlmWidth: nlmResult.width,
      nlmHeight: nlmResult.height,
      nlmAvailable: adapter.nlmAvailable,
    });
  } catch (error) {
    workerScope.postMessage({
      ok: false,
      error: `${stage}: ${describeError(error)}`,
    });
  }
};
