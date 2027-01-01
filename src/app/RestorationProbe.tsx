import { useEffect, useState } from "react";
import { restoreImageInWorker } from "../lib/pipeline";
import type { RestorationWorkerResponse } from "../lib/pipeline";
import type { PixelImage } from "../lib/restoration/types";

type ProbeResult =
  | Extract<RestorationWorkerResponse, { type: "complete" }>
  | { type: "error"; error: string };

function makeHighlightFixture(): PixelImage {
  const width = 32;
  const height = 32;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const value = pixel % width < width / 2 ? 160 : 255;
    const offset = pixel * 4;
    data[offset] = value;
    data[offset + 1] = value;
    data[offset + 2] = value;
    data[offset + 3] = 255;
  }
  return { data, width, height };
}

const highlightFixture = makeHighlightFixture();

export default function RestorationProbe() {
  const [result, setResult] = useState<ProbeResult | null>(null);

  useEffect(() => {
    let active = true;
    void restoreImageInWorker({
      requestId: crypto.randomUUID(),
      image: highlightFixture,
      sourceFormat: "png",
      mode: "balanced",
      strength: 50,
      toggles: {
        brightness: true,
        denoise: false,
        contrast: false,
        sharpen: false,
        deblur: false,
        superResolution: false,
      },
    }).then(
      (response) => {
        if (active) {
          setResult(response);
        }
      },
      (error: unknown) => {
        if (active) {
          setResult({
            type: "error",
            error: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );

    return () => {
      active = false;
    };
  }, []);

  const status = result
    ? result.type === "complete"
      ? "passed"
      : "failed"
    : "running";
  const changed =
    result?.type === "complete" &&
    result.image.data.some(
      (value, index) => value !== highlightFixture.data[index],
    );

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <section className="flex max-w-xl flex-col gap-3 text-center">
        <h1 className="text-2xl font-semibold">
          Restoration worker verification
        </h1>
        <p data-testid="restoration-status">{status}</p>
        {result?.type === "complete" ? (
          <p
            data-testid="restoration-results"
            data-operations={result.appliedOperations.join(",")}
            data-output-width={String(result.image.width)}
            data-output-height={String(result.image.height)}
            data-output-changed={String(changed)}
            data-ai-denoise-available={String(
              result.aiAvailability.denoise.available,
            )}
            data-ai-denoise-cost={String(
              result.aiAvailability.denoise.estimatedCostPerMegapixel,
            )}
          >
            Routed and applied{" "}
            {result.appliedOperations.join(", ") || "no operations"}.
          </p>
        ) : result?.type === "error" ? (
          <p role="alert">{result.error}</p>
        ) : (
          <p role="status">Analyzing and restoring in a Web Worker…</p>
        )}
      </section>
    </main>
  );
}
