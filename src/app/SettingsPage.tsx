import { useEffect, useState } from "react";
import {
  detectCapabilities,
  type Capabilities,
} from "@/lib/capabilities/capabilities";

interface CapabilityRow {
  name: string;
  status: string;
  explanation: string;
}

function formatAvailability(value: boolean): string {
  return value ? "Available" : "Not available";
}

function getCapabilityRows(capabilities: Capabilities): CapabilityRow[] {
  return [
    {
      name: "WebGPU",
      status: capabilities.webgpu.available
        ? "GPU adapter available"
        : "No GPU adapter available",
      explanation: capabilities.webgpu.available
        ? `Maximum buffer: ${capabilities.webgpu.maxBufferSize ?? "not reported"} bytes; maximum storage binding: ${capabilities.webgpu.maxStorageBufferBindingSize ?? "not reported"} bytes; half-precision shaders: ${formatAvailability(capabilities.webgpu.shaderF16 === true)}.`
        : "This browser did not provide a usable WebGPU adapter.",
    },
    {
      name: "WebAssembly",
      status: formatAvailability(capabilities.wasm),
      explanation: "Runs compiled processing code in this browser.",
    },
    {
      name: "WebAssembly SIMD",
      status: formatAvailability(capabilities.wasmSimd),
      explanation: "Allows WebAssembly code to use vector instructions.",
    },
    {
      name: "WebAssembly threads",
      status: formatAvailability(capabilities.wasmThreads),
      explanation:
        "Needs shared memory and a cross-origin-isolated page; this is not a measure of processing quality.",
    },
    {
      name: "Hardware concurrency",
      status:
        capabilities.hardwareConcurrency === null
          ? "Not reported"
          : `${capabilities.hardwareConcurrency} logical processors`,
      explanation: "The browser-reported parallel processor count.",
    },
    {
      name: "Device memory",
      status:
        capabilities.deviceMemory === null
          ? "Not exposed by this browser"
          : `Approximately ${capabilities.deviceMemory} GiB`,
      explanation: "A browser-provided estimate, when available.",
    },
    {
      name: "IndexedDB",
      status: formatAvailability(capabilities.indexedDB),
      explanation: "Local browser storage; no server or account is involved.",
    },
    {
      name: "OffscreenCanvas",
      status: formatAvailability(capabilities.offscreenCanvas),
      explanation: "Can draw into a canvas without a visible page element.",
    },
    {
      name: "Image resizing",
      status: formatAvailability(capabilities.imageBitmapResize),
      explanation: "Can decode an image bitmap at a requested smaller size.",
    },
    {
      name: "Persistent storage",
      status: capabilities.storagePersistence.supported
        ? capabilities.storagePersistence.persisted
          ? "Storage is persistent"
          : "Supported, but not currently persistent"
        : "Persistence status is unavailable",
      explanation:
        "Reports the browser's current storage-persistence status; this page does not request persistence.",
    },
  ];
}

export default function SettingsPage() {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void detectCapabilities()
      .then((result) => {
        if (active) {
          setCapabilities(result);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Capability detection could not complete.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto flex max-w-3xl flex-col gap-6">
        <a className="text-sm text-primary underline" href="/">
          Back to home
        </a>
        <header className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
          <p className="text-muted-foreground">
            Browser capabilities are detected on this device. Images are not
            uploaded.
          </p>
        </header>
        <section
          aria-labelledby="capabilities-heading"
          className="flex flex-col gap-4"
        >
          <h2 id="capabilities-heading" className="text-xl font-medium">
            Browser capabilities
          </h2>
          {error ? (
            <p role="alert">Could not detect capabilities: {error}</p>
          ) : capabilities ? (
            <dl className="grid gap-3">
              {getCapabilityRows(capabilities).map((row) => (
                <div
                  className="rounded-lg border border-neutral-200 p-4"
                  key={row.name}
                >
                  <dt className="font-medium">{row.name}</dt>
                  <dd className="mt-1 text-sm">
                    <span>{row.status}</span>
                    <p className="mt-1 text-muted-foreground">
                      {row.explanation}
                    </p>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p role="status">Checking this browser…</p>
          )}
        </section>
      </section>
    </main>
  );
}
