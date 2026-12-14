import { clahe } from "../lib/restoration/clahe";
import { denoise } from "../lib/restoration/denoise";
import {
  createOpenCvAdapter,
  type OpenCvRuntime,
} from "../lib/restoration/opencvAdapter";
import type { PixelImage } from "../lib/restoration/types";

interface VerificationWorkerScope {
  readonly location: { origin: string };
  Module?: { locateFile: (path: string) => string };
  cv?: Promise<OpenCvRuntime>;
  importScripts(...urls: string[]): void;
  onmessage: ((event: MessageEvent<{ type: "verify" }>) => void) | null;
  postMessage(message: VerificationResponse): void;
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

  try {
    workerScope.Module = {
      locateFile: (path) =>
        path.endsWith(".wasm")
          ? `${workerScope.location.origin}/opencv/opencv_js.wasm`
          : path,
    };
    workerScope.importScripts(
      `${workerScope.location.origin}/opencv/opencv.js`,
    );
    const cv = await workerScope.cv;
    if (!cv) {
      throw new Error("OpenCV.js did not initialize in the worker.");
    }

    const adapter = createOpenCvAdapter(cv);
    if (!adapter.nlmAvailable) {
      throw new Error("The custom build did not expose NLM denoising.");
    }
    const fixture = makeFixture();
    adapter.verifyNlmBindings(fixture);
    const claheResult = clahe(
      fixture,
      { clipLimit: 2, tileGridWidth: 4, tileGridHeight: 4 },
      adapter,
    ).image;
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
      error:
        error instanceof Error
          ? error.message
          : "OpenCV.js worker verification failed.",
    });
  }
};
