import {
  createUnavailableAiAvailability,
  validateAiAvailability,
} from "../lib/ai/availability";
import { detectCapabilities } from "../lib/capabilities/capabilities";
import { analyzeDegradation } from "../lib/detection";
import { executeRestorationPlan } from "../lib/pipeline/executor";
import type {
  RestorationWorkerRequest,
  RestorationWorkerResponse,
} from "../lib/pipeline/protocol";
import { buildRestorationPlan } from "../lib/routing";
import type { OperationToggles, RestorationMode } from "../lib/routing/types";
import { loadOpenCvAdapter } from "./openCvAdapterLoader";

interface RestorationWorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(
    message: RestorationWorkerResponse,
    transfer?: Transferable[],
  ): void;
}

const workerScope = globalThis as unknown as RestorationWorkerScope;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isToggleSet(value: unknown): value is OperationToggles {
  if (!isRecord(value)) {
    return false;
  }
  return [
    "brightness",
    "denoise",
    "contrast",
    "sharpen",
    "deblur",
    "superResolution",
  ].every((key) => typeof value[key] === "boolean");
}

function isRestorationMode(value: unknown): value is RestorationMode {
  return value === "conservative" || value === "balanced" || value === "strong";
}

function isRequest(value: unknown): value is RestorationWorkerRequest {
  if (!isRecord(value) || !isRecord(value.image)) {
    return false;
  }
  const image = value.image;
  return (
    value.type === "restore" &&
    typeof value.requestId === "string" &&
    value.requestId.length > 0 &&
    typeof value.sourceFormat === "string" &&
    isRestorationMode(value.mode) &&
    typeof value.strength === "number" &&
    Number.isFinite(value.strength) &&
    value.strength >= 0 &&
    value.strength <= 100 &&
    isToggleSet(value.toggles) &&
    image.data instanceof Uint8ClampedArray &&
    typeof image.width === "number" &&
    typeof image.height === "number"
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function requestIdFrom(value: unknown): string {
  return isRecord(value) && typeof value.requestId === "string"
    ? value.requestId
    : "unknown";
}

workerScope.onmessage = async (event) => {
  const requestId = requestIdFrom(event.data);
  try {
    if (!isRequest(event.data)) {
      throw new TypeError(
        "The restoration worker received an invalid request.",
      );
    }

    const { image, sourceFormat, mode, strength, toggles } = event.data;
    const report = analyzeDegradation(image, sourceFormat);
    const capabilities = await detectCapabilities();
    const ai = validateAiAvailability(createUnavailableAiAvailability());
    const plan = buildRestorationPlan({
      report,
      dimensions: { width: image.width, height: image.height },
      mode,
      strength,
      capabilities,
      toggles,
      ai,
    });
    const needsOpenCv = plan.steps.some(
      (step) =>
        step.operation === "clahe" ||
        (step.operation === "denoise" && step.params.method === "bilateral"),
    );
    const execution = await executeRestorationPlan(image, plan, {
      ...(needsOpenCv ? { loadOpenCvAdapter } : {}),
    });
    const response: RestorationWorkerResponse = {
      type: "complete",
      requestId,
      image: execution.image,
      report,
      aiAvailability: ai,
      plan,
      appliedOperations: execution.appliedOperations,
    };
    workerScope.postMessage(response, [execution.image.data.buffer]);
  } catch (error) {
    workerScope.postMessage({
      type: "error",
      requestId,
      error: errorMessage(error),
    });
  }
};
