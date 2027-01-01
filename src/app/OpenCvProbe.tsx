import { useEffect, useState } from "react";

type ProbeResult =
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

export default function OpenCvProbe() {
  const [result, setResult] = useState<ProbeResult | null>(null);

  useEffect(() => {
    const worker = new Worker(
      new URL("../workers/opencvVerification.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = (event: MessageEvent<ProbeResult>) => {
      setResult(event.data);
      worker.terminate();
    };
    worker.onerror = (event) => {
      setResult({ ok: false, error: event.message });
      worker.terminate();
    };
    worker.postMessage({ type: "verify" });

    return () => worker.terminate();
  }, []);

  const status = result?.ok ? "passed" : result ? "failed" : "running";

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <section className="flex max-w-xl flex-col gap-3 text-center">
        <h1 className="text-2xl font-semibold">OpenCV worker verification</h1>
        <p data-testid="opencv-status">{status}</p>
        {result?.ok ? (
          <p
            data-testid="opencv-results"
            data-clahe-changed={String(result.claheChanged)}
            data-clahe-valid={String(result.claheValid)}
            data-clahe-width={String(result.claheWidth)}
            data-clahe-height={String(result.claheHeight)}
            data-clahe-duration-ms={String(result.claheDurationMs)}
            data-grayscale-nlm-changed={String(result.grayscaleNlmChanged)}
            data-grayscale-nlm-valid={String(result.grayscaleNlmValid)}
            data-colored-nlm-changed={String(result.coloredNlmChanged)}
            data-colored-nlm-valid={String(result.coloredNlmValid)}
            data-nlm-changed={String(result.nlmChanged)}
            data-nlm-valid={String(result.nlmValid)}
            data-nlm-width={String(result.nlmWidth)}
            data-nlm-height={String(result.nlmHeight)}
            data-nlm-bindings-duration-ms={String(result.nlmBindingsDurationMs)}
            data-nlm-duration-ms={String(result.nlmDurationMs)}
            data-nlm-available={String(result.nlmAvailable)}
          >
            CLAHE and NLM completed in a Web Worker at {result.claheWidth}×
            {result.claheHeight}; CLAHE {result.claheDurationMs.toFixed(2)} ms,
            NLM bindings {result.nlmBindingsDurationMs.toFixed(2)} ms, adapter
            NLM {result.nlmDurationMs.toFixed(2)} ms.
          </p>
        ) : result ? (
          <p role="alert">{result.error}</p>
        ) : (
          <p role="status">Loading the local OpenCV.js build…</p>
        )}
      </section>
    </main>
  );
}
