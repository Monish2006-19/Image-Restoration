import type { DegradationResult } from "../detection/types";
import { validateAiAvailability } from "../ai/availability";
import type {
  AiOperationAvailability,
  PlannedOperation,
  RestorationPlan,
  RestorationPlanStep,
  RoutingInput,
} from "./types";

const CONSERVATIVE_STRENGTH_CAP = 40;
const MINIMUM_SEVERITY = {
  conservative: 1,
  balanced: 1,
  strong: 0,
} as const;
const SEVERITY_RANK = { low: 0, medium: 1, high: 2 } as const;

interface AiDecision {
  readonly allowed: boolean;
  readonly reason: string;
}

function validateInput(input: RoutingInput): void {
  const { width, height } = input.dimensions;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Number.isSafeInteger(width * height) ||
    !Number.isSafeInteger(width * 2) ||
    !Number.isSafeInteger(height * 2)
  ) {
    throw new RangeError("Image dimensions must be positive safe integers.");
  }
  if (
    !Number.isFinite(input.strength) ||
    input.strength < 0 ||
    input.strength > 100
  ) {
    throw new RangeError("strength must be between 0 and 100.");
  }
  if (
    !Number.isFinite(input.ai.maximumEstimatedCost) ||
    input.ai.maximumEstimatedCost < 0
  ) {
    throw new RangeError("maximumEstimatedCost must be a non-negative number.");
  }
  if (!["conservative", "balanced", "strong"].includes(input.mode)) {
    throw new TypeError("mode must be conservative, balanced, or strong.");
  }
  for (const operation of [
    "brightness",
    "denoise",
    "contrast",
    "sharpen",
    "deblur",
    "superResolution",
  ] as const) {
    if (typeof input.toggles[operation] !== "boolean") {
      throw new TypeError(`${operation} toggle must be a boolean.`);
    }
  }
  validateAiAvailability(input.ai);
}

function isDetectedAtModeSeverity(
  result: DegradationResult,
  input: RoutingInput,
): boolean {
  return (
    result.detected &&
    SEVERITY_RANK[result.severity] >= MINIMUM_SEVERITY[input.mode]
  );
}

function effectiveStrength(input: RoutingInput): number {
  const strength =
    input.mode === "conservative"
      ? Math.min(input.strength, CONSERVATIVE_STRENGTH_CAP)
      : input.strength;
  return strength / 100;
}

function reasonForDetection(result: DegradationResult, issue: string): string {
  return `${issue} The detector reported ${result.severity} estimated severity. ${result.explanation}`;
}

function aiDecision(
  availability: AiOperationAvailability,
  input: RoutingInput,
): AiDecision {
  if (!availability.available) {
    return { allowed: false, reason: "the AI operation is unavailable" };
  }
  if (!input.capabilities.wasm) {
    return {
      allowed: false,
      reason: "WebAssembly is unavailable on this device",
    };
  }

  const costPerMegapixel = availability.estimatedCostPerMegapixel;
  if (
    costPerMegapixel === null ||
    !Number.isFinite(costPerMegapixel) ||
    costPerMegapixel < 0
  ) {
    return {
      allowed: false,
      reason: "a valid AI cost estimate is unavailable",
    };
  }

  const megapixels =
    (input.dimensions.width * input.dimensions.height) / 1_000_000;
  const estimatedCost = costPerMegapixel * megapixels;
  if (estimatedCost > input.ai.maximumEstimatedCost) {
    return {
      allowed: false,
      reason: `estimated cost ${estimatedCost.toFixed(2)} exceeds the allowed budget ${input.ai.maximumEstimatedCost.toFixed(2)}`,
    };
  }

  return {
    allowed: true,
    reason: `estimated cost ${estimatedCost.toFixed(2)} is within the allowed budget`,
  };
}

function isOverexposed(
  brightness: RoutingInput["report"]["brightness"],
): boolean {
  return brightness.clippedHighlightFraction > brightness.clippedShadowFraction;
}

export function buildRestorationPlan(input: RoutingInput): RestorationPlan {
  validateInput(input);

  const steps: RestorationPlanStep[] = [];
  const skipped: { operation: PlannedOperation; reason: string }[] = [];
  const warnings: string[] = [];
  const strength = effectiveStrength(input);
  const { report, toggles } = input;
  const brightnessDetected = isDetectedAtModeSeverity(report.brightness, input);
  const noiseDetected = isDetectedAtModeSeverity(report.noise, input);
  const contrastDetected = isDetectedAtModeSeverity(report.contrast, input);
  const blurDetected = isDetectedAtModeSeverity(report.blur, input);
  const compressionDetected = isDetectedAtModeSeverity(
    report.compression,
    input,
  );
  const pixelationDetected = isDetectedAtModeSeverity(report.pixelation, input);

  if (input.mode === "strong") {
    warnings.push(
      "Strong mode may invent or alter image details; compare the result with the original.",
    );
  }

  if (brightnessDetected) {
    if (!toggles.brightness) {
      skipped.push({
        operation: "gamma",
        reason: "Brightness correction is disabled by the user.",
      });
    } else if (strength === 0) {
      skipped.push({
        operation: "gamma",
        reason: "Requested strength is zero.",
      });
    } else if (!isOverexposed(report.brightness)) {
      skipped.push({
        operation: "gamma",
        reason:
          "The estimate does not show highlight-dominant overexposure. Automatic brightening is withheld because image statistics cannot distinguish underexposure from an intentionally dark image.",
      });
    } else {
      const appliedStrength = strength;
      steps.push({
        operation: "gamma",
        params: {
          strength: appliedStrength,
          gamma: 1 + appliedStrength,
        },
        reason: reasonForDetection(
          report.brightness,
          "Highlight clipping exceeds shadow clipping; gamma darkening is selected rather than brightening.",
        ),
      });
    }
  }

  const denoiseNeeded = noiseDetected || compressionDetected;
  let denoisingApplied = false;
  if (denoiseNeeded) {
    if (!toggles.denoise) {
      skipped.push({
        operation: "denoise",
        reason: "Denoising is disabled by the user.",
      });
    } else if (strength === 0) {
      skipped.push({
        operation: "denoise",
        reason: "Requested strength is zero.",
      });
    } else if (compressionDetected) {
      const mildStrength = Math.min(strength, 0.25);
      steps.push({
        operation: "denoise",
        params: { method: "bilateral", strength: mildStrength },
        reason: reasonForDetection(
          report.compression,
          "Compression artifacts are estimated; mild classical bilateral denoising is preferred to avoid excessive smoothing.",
        ),
      });
      denoisingApplied = true;
    } else {
      const ai = aiDecision(input.ai.denoise, input);
      const appliedStrength = strength;
      steps.push({
        operation: "denoise",
        params: {
          method: ai.allowed ? "ai" : "bilateral",
          strength: appliedStrength,
        },
        reason: ai.allowed
          ? reasonForDetection(
              report.noise,
              `AI denoising is available, WebAssembly is supported, and its ${ai.reason}.`,
            )
          : reasonForDetection(
              report.noise,
              `Classical bilateral denoising is selected because ${ai.reason}.`,
            ),
      });
      denoisingApplied = true;
    }
  }

  if (contrastDetected) {
    if (!toggles.contrast) {
      skipped.push({
        operation: "clahe",
        reason: "Contrast correction is disabled by the user.",
      });
    } else if (strength === 0) {
      skipped.push({
        operation: "clahe",
        reason: "Requested strength is zero.",
      });
    } else if (compressionDetected) {
      skipped.push({
        operation: "clahe",
        reason:
          "CLAHE is skipped because compression artifacts are estimated and local contrast enhancement could accentuate them.",
      });
    } else {
      steps.push({
        operation: "clahe",
        params: {
          clipLimit: 1 + 3 * strength,
          tileGridWidth: 8,
          tileGridHeight: 8,
        },
        reason: reasonForDetection(
          report.contrast,
          "The contrast detector fired; CLAHE is applied only because estimated contrast is below the mode threshold.",
        ),
      });
    }
  }

  if (blurDetected) {
    const noiseIsHigh = report.noise.severity === "high";
    const noiseIsUnprocessed =
      noiseIsHigh && (!toggles.denoise || !denoisingApplied);
    if (compressionDetected) {
      const reason =
        "Sharpening and deblurring are skipped because compression artifacts are estimated; sharpening could emphasize block and ringing artifacts.";
      skipped.push({ operation: "unsharp-mask", reason });
      if (report.blur.severity === "high" && toggles.deblur) {
        skipped.push({ operation: "deblur", reason });
      }
    } else if (noiseIsUnprocessed) {
      const reason =
        "Sharpening and deblurring are skipped because high estimated noise remains without a denoising step.";
      skipped.push({ operation: "unsharp-mask", reason });
      if (report.blur.severity === "high" && toggles.deblur) {
        skipped.push({ operation: "deblur", reason });
      }
      warnings.push(
        "High estimated noise remains without denoising; sharpening is suppressed to avoid amplifying it.",
      );
    } else if (strength === 0) {
      skipped.push({
        operation: "unsharp-mask",
        reason: "Requested strength is zero.",
      });
    } else if (report.blur.severity === "high" && toggles.deblur) {
      const ai = aiDecision(input.ai.deblur, input);
      if (ai.allowed) {
        steps.push({
          operation: "deblur",
          params: { strength },
          reason: reasonForDetection(
            report.blur,
            `AI deblurring is available and its ${ai.reason}.`,
          ),
        });
      } else {
        skipped.push({
          operation: "deblur",
          reason: `AI deblurring is not selected because ${ai.reason}.`,
        });
        addSharpenStep(steps, skipped, input, strength, report.blur);
      }
    } else {
      if (report.blur.severity === "high" && !toggles.deblur) {
        skipped.push({
          operation: "deblur",
          reason: "AI deblurring is disabled by the user.",
        });
      }
      addSharpenStep(steps, skipped, input, strength, report.blur);
    }
  }

  if (pixelationDetected) {
    if (!toggles.superResolution) {
      skipped.push({
        operation: "super-resolution",
        reason: "Super-resolution is disabled by the user.",
      });
    } else if (strength === 0) {
      skipped.push({
        operation: "super-resolution",
        reason: "Requested strength is zero.",
      });
    } else {
      const ai = aiDecision(input.ai.superResolution, input);
      if (ai.allowed) {
        steps.push({
          operation: "super-resolution",
          params: {
            scale: 2,
            width: input.dimensions.width * 2,
            height: input.dimensions.height * 2,
          },
          reason: reasonForDetection(
            report.pixelation,
            `AI super-resolution is available and its ${ai.reason}.`,
          ),
        });
      } else {
        skipped.push({
          operation: "super-resolution",
          reason: `Super-resolution is not selected because ${ai.reason}.`,
        });
      }
    }
  }

  return { steps, skipped, warnings };
}

function addSharpenStep(
  steps: RestorationPlanStep[],
  skipped: { operation: PlannedOperation; reason: string }[],
  input: RoutingInput,
  strength: number,
  blur: DegradationResult,
): void {
  if (!input.toggles.sharpen) {
    skipped.push({
      operation: "unsharp-mask",
      reason: "Sharpening is disabled by the user.",
    });
    return;
  }

  steps.push({
    operation: "unsharp-mask",
    params: {
      radius: 1.5,
      amount: 1.5 * strength,
      threshold: 4,
      maxOvershoot: 16,
    },
    reason: reasonForDetection(
      blur,
      "A bounded unsharp mask is selected for estimated blur; it enhances existing edges and cannot recover missing detail.",
    ),
  });
}
