import type { AiAvailability, AiOperationAvailability } from "../routing/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function validateOperationAvailability(
  value: unknown,
  operation: string,
): AiOperationAvailability {
  if (!isRecord(value) || typeof value.available !== "boolean") {
    throw new TypeError(
      `AI ${operation} availability must be an object with an available flag.`,
    );
  }

  const cost = value.estimatedCostPerMegapixel;
  if (
    cost !== null &&
    (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0)
  ) {
    throw new RangeError(
      `AI ${operation} estimatedCostPerMegapixel must be null or a finite non-negative number.`,
    );
  }

  return {
    available: value.available,
    estimatedCostPerMegapixel: cost,
  };
}

export function validateAiAvailability(value: unknown): AiAvailability {
  if (!isRecord(value)) {
    throw new TypeError("AI availability must be an object.");
  }
  const maximumEstimatedCost = value.maximumEstimatedCost;
  if (
    typeof maximumEstimatedCost !== "number" ||
    !Number.isFinite(maximumEstimatedCost) ||
    maximumEstimatedCost < 0
  ) {
    throw new RangeError(
      "AI maximumEstimatedCost must be a finite non-negative number.",
    );
  }

  return {
    denoise: validateOperationAvailability(value.denoise, "denoise"),
    deblur: validateOperationAvailability(value.deblur, "deblur"),
    superResolution: validateOperationAvailability(
      value.superResolution,
      "super-resolution",
    ),
    maximumEstimatedCost,
  };
}

export function createUnavailableAiAvailability(): AiAvailability {
  return {
    denoise: { available: false, estimatedCostPerMegapixel: null },
    deblur: { available: false, estimatedCostPerMegapixel: null },
    superResolution: { available: false, estimatedCostPerMegapixel: null },
    maximumEstimatedCost: 0,
  };
}
