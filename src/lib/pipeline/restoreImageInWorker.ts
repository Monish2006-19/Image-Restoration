import { validatePixelImage } from "../restoration/pixels";
import type { PixelImage } from "../restoration/types";
import type {
  RestorationWorkerRequest,
  RestorationWorkerResponse,
} from "./protocol";

type RestoreRequestInput = Omit<RestorationWorkerRequest, "type">;
type CompletedRestoration = Extract<
  RestorationWorkerResponse,
  { type: "complete" }
>;

export interface RestoreWorkerOptions {
  readonly signal?: AbortSignal;
}

export function restoreImageInWorker(
  request: RestoreRequestInput,
  options: RestoreWorkerOptions = {},
): Promise<CompletedRestoration> {
  validatePixelImage(request.image);
  if (options.signal?.aborted) {
    return Promise.reject(
      new DOMException("Restoration was cancelled.", "AbortError"),
    );
  }
  if (!request.requestId || !request.sourceFormat) {
    return Promise.reject(
      new TypeError("requestId and sourceFormat must be non-empty strings."),
    );
  }

  let worker: Worker;
  try {
    worker = new Worker(
      new URL("../../workers/restoration.worker.ts", import.meta.url),
      { type: "module" },
    );
  } catch (error) {
    return Promise.reject(
      error instanceof Error
        ? error
        : new Error("The restoration worker could not be created."),
    );
  }
  const pixels = new Uint8ClampedArray(request.image.data);
  const image: PixelImage = {
    data: pixels,
    width: request.image.width,
    height: request.image.height,
  };

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      options.signal?.removeEventListener("abort", abort);
      worker.terminate();
      callback();
    };
    const abort = (): void => {
      finish(() =>
        reject(new DOMException("Restoration was cancelled.", "AbortError")),
      );
    };

    options.signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event: MessageEvent<RestorationWorkerResponse>) => {
      const response = event.data;
      if (response.requestId !== request.requestId) {
        finish(() =>
          reject(
            new Error("Restoration worker returned a mismatched request id."),
          ),
        );
        return;
      }
      if (response.type === "error") {
        finish(() => reject(new Error(response.error)));
        return;
      }
      finish(() => resolve(response));
    };
    worker.onerror = (event) => {
      finish(() =>
        reject(
          new Error(
            event.message ||
              "The restoration worker encountered an unknown error.",
          ),
        ),
      );
    };
    worker.onmessageerror = () => {
      finish(() =>
        reject(
          new Error("The restoration worker returned an unreadable message."),
        ),
      );
    };

    try {
      const message: RestorationWorkerRequest = {
        ...request,
        type: "restore",
        image,
      };
      worker.postMessage(message, [pixels.buffer]);
      if (options.signal?.aborted) {
        abort();
      }
    } catch (error) {
      finish(() =>
        reject(
          error instanceof Error
            ? error
            : new Error(
                "The restoration request could not be sent to its worker.",
              ),
        ),
      );
    }
  });
}
