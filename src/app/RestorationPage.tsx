import {
  Download,
  ImagePlus,
  LoaderCircle,
  ShieldCheck,
  WandSparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  decodeImage,
  extractMetadata,
  type ImageMetadata,
} from "../lib/decoding";
import { restoreImageInWorker } from "../lib/pipeline";
import type { PixelImage } from "../lib/restoration/types";
import type {
  OperationToggles,
  RestorationMode,
  RestorationPlan,
} from "../lib/routing/types";

interface LoadedImage {
  readonly pixels: PixelImage;
  readonly metadata: ImageMetadata;
  readonly wasDownscaled: boolean;
}

type WorkflowStatus = "idle" | "decoding" | "ready" | "processing" | "complete";

const INITIAL_TOGGLES: OperationToggles = {
  brightness: true,
  denoise: true,
  contrast: true,
  sharpen: true,
  deblur: false,
  superResolution: false,
};

const TOGGLE_OPTIONS: readonly {
  operation: keyof OperationToggles;
  label: string;
}[] = [
  { operation: "brightness", label: "Brightness correction (gamma)" },
  { operation: "denoise", label: "Denoising (classical fallback)" },
  { operation: "contrast", label: "Contrast enhancement (CLAHE)" },
  { operation: "sharpen", label: "Sharpening (unsharp mask)" },
];

const MODES: readonly RestorationMode[] = [
  "conservative",
  "balanced",
  "strong",
];

async function encodePng(image: PixelImage): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("A canvas context is unavailable for PNG export.");
  }

  const frame = context.createImageData(image.width, image.height);
  frame.data.set(image.data);
  context.putImageData(frame, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error("The restored image could not be encoded as PNG."));
      }
    }, "image/png");
  });
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}

function outputFileName(fileName: string): string {
  const baseName = fileName.replace(/\.[^.]+$/, "") || "restored-image";
  return `${baseName}-restored.png`;
}

export default function RestorationPage() {
  const [file, setFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<LoadedImage | null>(null);
  const [plan, setPlan] = useState<RestorationPlan | null>(null);
  const [mode, setMode] = useState<RestorationMode>("balanced");
  const [strength, setStrength] = useState(50);
  const [toggles, setToggles] = useState<OperationToggles>(INITIAL_TOGGLES);
  const [status, setStatus] = useState<WorkflowStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const selectionVersion = useRef(0);

  useEffect(
    () => () => {
      activeRequest.current?.abort();
    },
    [],
  );
  useEffect(
    () => () => {
      if (sourceUrl) {
        URL.revokeObjectURL(sourceUrl);
      }
    },
    [sourceUrl],
  );
  useEffect(
    () => () => {
      if (resultUrl) {
        URL.revokeObjectURL(resultUrl);
      }
    },
    [resultUrl],
  );

  async function selectFile(selectedFile: File | null): Promise<void> {
    selectionVersion.current += 1;
    const version = selectionVersion.current;
    activeRequest.current?.abort();
    activeRequest.current = null;
    setFile(selectedFile);
    setSourceUrl(selectedFile ? URL.createObjectURL(selectedFile) : null);
    setResultUrl(null);
    setLoadedImage(null);
    setPlan(null);
    setError(null);

    if (!selectedFile) {
      setStatus("idle");
      return;
    }

    setStatus("decoding");
    try {
      const [metadata, decoded] = await Promise.all([
        extractMetadata(selectedFile),
        decodeImage(selectedFile),
      ]);
      if (version !== selectionVersion.current) {
        return;
      }
      setLoadedImage({
        pixels: {
          data: decoded.imageData.data,
          width: decoded.workingWidth,
          height: decoded.workingHeight,
        },
        metadata,
        wasDownscaled: decoded.wasDownscaled,
      });
      setStatus("ready");
    } catch (cause) {
      if (version === selectionVersion.current) {
        setError(
          cause instanceof Error
            ? cause.message
            : "The selected image could not be decoded.",
        );
        setStatus("idle");
      }
    }
  }

  async function restoreSelectedImage(): Promise<void> {
    if (!file || !loadedImage || status === "processing") {
      return;
    }

    const controller = new AbortController();
    activeRequest.current?.abort();
    activeRequest.current = controller;
    setStatus("processing");
    setError(null);
    setResultUrl(null);
    setPlan(null);

    try {
      const response = await restoreImageInWorker(
        {
          requestId: crypto.randomUUID(),
          image: loadedImage.pixels,
          sourceFormat: loadedImage.metadata.mime,
          mode,
          strength,
          toggles,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) {
        return;
      }
      const png = await encodePng(response.image);
      if (controller.signal.aborted) {
        return;
      }
      setPlan(response.plan);
      setResultUrl(URL.createObjectURL(png));
      setStatus("complete");
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Restoration could not be completed.",
        );
        setStatus("ready");
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
      }
    }
  }

  function updateToggle(
    operation: keyof OperationToggles,
    enabled: boolean,
  ): void {
    setToggles((current) => ({ ...current, [operation]: enabled }));
  }

  const statusMessage = {
    idle: "Choose an image to begin.",
    decoding: "Validating and decoding the image on this device…",
    ready: "Image is ready for local restoration.",
    processing: "Analyzing and restoring in a Web Worker…",
    complete: "Restoration is complete. Your original remains unchanged.",
  }[status];

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <header className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <a className="text-sm text-primary underline" href="/">
              Intelligent Image Restoration
            </a>
            <a className="text-sm text-primary underline" href="/settings">
              Settings
            </a>
          </div>
          <div className="flex items-start gap-3">
            <WandSparkles
              aria-hidden="true"
              className="mt-1 size-7 text-primary"
            />
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">
                Restore an image
              </h1>
              <p className="mt-2 max-w-2xl text-muted-foreground">
                Select a local image, review the proposed operations, and save
                the result as a new PNG. The original file is never changed.
              </p>
            </div>
          </div>
        </header>

        <p className="flex items-start gap-2 rounded-lg border border-neutral-200 p-4 text-sm">
          <ShieldCheck
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-primary"
          />
          <span>
            Images stay in this browser. Processing runs in a local Web Worker;
            no image is uploaded. No verified local AI model is installed, so
            available restoration uses classical filters, not AI.
          </span>
        </p>

        <section
          aria-labelledby="image-input-heading"
          className="flex flex-col gap-4 rounded-xl border border-neutral-200 p-5"
        >
          <h2 id="image-input-heading" className="text-xl font-medium">
            1. Choose an image
          </h2>
          <label
            htmlFor="image-file"
            className="flex w-fit cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 font-medium text-white hover:opacity-90"
          >
            <ImagePlus aria-hidden="true" className="size-5" />
            Select JPEG, PNG, or WebP
          </label>
          <input
            id="image-file"
            className="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const selectedFile = event.currentTarget.files?.[0] ?? null;
              event.currentTarget.value = "";
              void selectFile(selectedFile);
            }}
          />
          {file ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="font-medium">{file.name}</span>
              <span className="text-muted-foreground">
                {loadedImage
                  ? `${loadedImage.metadata.width} × ${loadedImage.metadata.height}`
                  : `${(file.size / 1024 / 1024).toFixed(2)} MiB`}
              </span>
              {loadedImage && (
                <button
                  className="text-primary underline"
                  type="button"
                  onClick={() => void selectFile(null)}
                >
                  Clear image
                </button>
              )}
            </div>
          ) : null}
          {loadedImage?.wasDownscaled ? (
            <p className="text-sm text-muted-foreground">
              Processing uses a browser-sized copy ({loadedImage.pixels.width} ×{" "}
              {loadedImage.pixels.height}); the original-resolution file remains
              unchanged.
            </p>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
        </section>

        <section
          aria-labelledby="settings-heading"
          className="grid gap-6 rounded-xl border border-neutral-200 p-5 lg:grid-cols-2"
        >
          <div className="flex flex-col gap-4">
            <h2 id="settings-heading" className="text-xl font-medium">
              2. Choose adjustments
            </h2>
            <label
              className="flex flex-col gap-2 text-sm font-medium"
              htmlFor="mode"
            >
              Mode
              <select
                id="mode"
                className="rounded-md border border-neutral-300 bg-background px-3 py-2"
                value={mode}
                onChange={(event) => {
                  const selectedMode = MODES.find(
                    (candidate) => candidate === event.currentTarget.value,
                  );
                  if (selectedMode) {
                    setMode(selectedMode);
                  }
                }}
              >
                <option value="conservative">Conservative</option>
                <option value="balanced">Balanced</option>
                <option value="strong">Strong</option>
              </select>
            </label>
            <label
              className="flex flex-col gap-2 text-sm font-medium"
              htmlFor="strength"
            >
              Strength: {strength}%
              <input
                id="strength"
                type="range"
                min="0"
                max="100"
                step="1"
                value={strength}
                onChange={(event) =>
                  setStrength(Number(event.currentTarget.value))
                }
              />
            </label>
          </div>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 font-medium">Allow these operations</legend>
            {TOGGLE_OPTIONS.map(({ operation, label }) => (
              <label
                className="flex items-center gap-2 text-sm"
                key={operation}
              >
                <input
                  type="checkbox"
                  checked={toggles[operation]}
                  onChange={(event) =>
                    updateToggle(operation, event.currentTarget.checked)
                  }
                />
                {label}
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={false} disabled />
              AI deblurring (no verified local model)
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={false} disabled />
              AI super-resolution (no verified local model)
            </label>
          </fieldset>
        </section>

        <section className="flex flex-wrap items-center gap-4">
          <button
            className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            type="button"
            disabled={
              !loadedImage || status === "decoding" || status === "processing"
            }
            onClick={() => void restoreSelectedImage()}
          >
            {status === "processing" ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-5 animate-spin"
              />
            ) : null}
            Restore image
          </button>
          <p aria-live="polite" data-testid="workflow-status" role="status">
            {statusMessage}
          </p>
        </section>

        {sourceUrl || resultUrl ? (
          <section
            aria-labelledby="preview-heading"
            className="flex flex-col gap-4"
          >
            <h2 id="preview-heading" className="text-xl font-medium">
              3. Compare and save
            </h2>
            <div className="grid gap-5 md:grid-cols-2">
              {sourceUrl ? (
                <figure className="flex flex-col gap-2">
                  <figcaption className="font-medium">Original</figcaption>
                  <img
                    className="max-h-[32rem] w-full rounded-lg border border-neutral-200 object-contain"
                    src={sourceUrl}
                    alt={`Original image: ${file?.name ?? "selected image"}`}
                  />
                </figure>
              ) : null}
              {resultUrl ? (
                <figure className="flex flex-col gap-2">
                  <figcaption className="font-medium">
                    Restored result
                  </figcaption>
                  <img
                    className="max-h-[32rem] w-full rounded-lg border border-neutral-200 object-contain"
                    src={resultUrl}
                    alt="Restored image preview"
                  />
                  <a
                    className="inline-flex w-fit items-center gap-2 text-primary underline"
                    download={outputFileName(file?.name ?? "restored-image")}
                    href={resultUrl}
                  >
                    <Download aria-hidden="true" className="size-4" />
                    Download restored PNG
                  </a>
                </figure>
              ) : null}
            </div>
            {plan ? (
              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <h3 className="font-medium">Applied plan</h3>
                  {plan.steps.length > 0 ? (
                    <ol className="mt-2 list-inside list-decimal space-y-2 text-sm">
                      {plan.steps.map((step, index) => (
                        <li key={`${step.operation}-${index}`}>
                          <strong>{step.operation}:</strong> {step.reason}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">
                      No restoration operations were recommended for this image.
                    </p>
                  )}
                  {plan.warnings.map((warning) => (
                    <p className="mt-2 text-sm text-amber-800" key={warning}>
                      {warning}
                    </p>
                  ))}
                </div>
                {plan.skipped.length > 0 ? (
                  <div>
                    <h3 className="font-medium">Skipped operations</h3>
                    <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                      {plan.skipped.map((step, index) => (
                        <li key={`${step.operation}-${index}`}>
                          <strong>{step.operation}:</strong> {step.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </main>
  );
}
