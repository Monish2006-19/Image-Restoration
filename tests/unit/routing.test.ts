import { describe, expect, it } from "vitest";
import {
  buildRestorationPlan,
  type AiAvailability,
  type OperationToggles,
  type RoutingInput,
} from "../../src/lib/routing";
import type {
  DegradationReport,
  DegradationResult,
  EstimatedSeverity,
} from "../../src/lib/detection";
import type { Capabilities } from "../../src/lib/capabilities/capabilities";

const cleanResult: DegradationResult = {
  detected: false,
  score: 0,
  severity: "low",
  explanation: "clean test fixture",
  calibrated: false,
};

function result(
  severity: EstimatedSeverity,
  overrides: Partial<DegradationResult> = {},
): DegradationResult {
  return {
    ...cleanResult,
    detected: true,
    score: severity === "high" ? 0.9 : 0.4,
    severity,
    explanation: `fixture ${severity}`,
    ...overrides,
  };
}

function makeReport(
  overrides: Partial<DegradationReport> = {},
): DegradationReport {
  return {
    blur: {
      ...cleanResult,
      laplacianVariance: 0,
      gradientEnergy: 0,
    },
    noise: {
      ...cleanResult,
      estimatedNoiseSigma: 0,
      flatSampleCount: 0,
    },
    brightness: {
      ...cleanResult,
      meanLuma: 128,
      p5: 32,
      p50: 128,
      p95: 224,
      clippedShadowFraction: 0,
      clippedHighlightFraction: 0,
    },
    contrast: {
      ...cleanResult,
      standardDeviation: 64,
      p2ToP98Range: 192,
      histogramEntropy: 6,
    },
    pixelation: {
      ...cleanResult,
      candidateBlockSize: null,
      gridEnergyRatio: 0,
    },
    compression: {
      ...cleanResult,
      sourceFormat: "png",
      blockBoundaryDiscontinuity: 0,
      ringingScore: 0,
    },
    ...overrides,
  };
}

const allEnabled: OperationToggles = {
  brightness: true,
  denoise: true,
  contrast: true,
  sharpen: true,
  deblur: true,
  superResolution: true,
};

const noAi: AiAvailability = {
  denoise: { available: false, estimatedCostPerMegapixel: null },
  deblur: { available: false, estimatedCostPerMegapixel: null },
  superResolution: { available: false, estimatedCostPerMegapixel: null },
  maximumEstimatedCost: 10,
};

const capabilities: Capabilities = {
  webgpu: {
    available: false,
    maxBufferSize: null,
    maxStorageBufferBindingSize: null,
    shaderF16: false,
  },
  wasm: true,
  wasmSimd: false,
  wasmThreads: false,
  hardwareConcurrency: 4,
  deviceMemory: 8,
  indexedDB: true,
  offscreenCanvas: true,
  imageBitmapResize: true,
  storagePersistence: { supported: true, persisted: false },
};

function input(overrides: Partial<RoutingInput> = {}): RoutingInput {
  return {
    report: makeReport(),
    dimensions: { width: 100, height: 100 },
    mode: "balanced",
    strength: 60,
    capabilities,
    toggles: allEnabled,
    ai: noAi,
    ...overrides,
  };
}

describe("buildRestorationPlan", () => {
  it.each([
    {
      name: "returns an empty plan for a clean image",
      input: input(),
      operations: [],
      skipped: [],
      warnings: [],
    },
    {
      name: "records a disabled brightness operation",
      input: input({
        report: makeReport({
          brightness: {
            ...makeReport().brightness,
            ...result("medium"),
            clippedShadowFraction: 0,
            clippedHighlightFraction: 0.08,
          },
        }),
        toggles: { ...allEnabled, brightness: false },
      }),
      operations: [],
      skipped: ["gamma"],
      warnings: [],
    },
    {
      name: "does not act on a low severity estimate in conservative mode",
      input: input({
        mode: "conservative",
        report: makeReport({
          noise: result("low") as DegradationReport["noise"],
        }),
      }),
      operations: [],
      skipped: [],
      warnings: [],
    },
    {
      name: "uses strong mode's lower threshold and always warns",
      input: input({
        mode: "strong",
        report: makeReport({
          noise: result("low") as DegradationReport["noise"],
        }),
        ai: {
          ...noAi,
          denoise: { available: true, estimatedCostPerMegapixel: 2 },
        },
      }),
      operations: ["denoise"],
      skipped: [],
      warnings: [
        "Strong mode may invent or alter image details; compare the result with the original.",
      ],
    },
    {
      name: "does not sharpen when high noise is undenoised",
      input: input({
        report: makeReport({
          blur: {
            ...makeReport().blur,
            ...result("high"),
          },
          noise: {
            ...makeReport().noise,
            ...result("high"),
          },
        }),
        toggles: { ...allEnabled, denoise: false },
      }),
      operations: [],
      skipped: ["denoise", "unsharp-mask", "deblur"],
      warnings: [
        "High estimated noise remains without denoising; sharpening is suppressed to avoid amplifying it.",
      ],
    },
    {
      name: "prefers mild denoising and never sharpens compression artifacts",
      input: input({
        report: makeReport({
          blur: {
            ...makeReport().blur,
            ...result("high"),
          },
          compression: {
            ...makeReport().compression,
            ...result("medium"),
            sourceFormat: "jpeg",
          },
        }),
      }),
      operations: ["denoise"],
      skipped: ["unsharp-mask", "deblur"],
      warnings: [],
    },
  ])("$name", ({ input: planInput, operations, skipped, warnings }) => {
    const plan = buildRestorationPlan(planInput);
    expect(plan.steps.map((step) => step.operation)).toEqual(operations);
    expect(plan.skipped.map((step) => step.operation)).toEqual(skipped);
    expect(plan.warnings).toEqual(warnings);
    expect(plan.steps.every((step) => step.reason.length > 0)).toBe(true);
    expect(plan.skipped.every((step) => step.reason.length > 0)).toBe(true);
  });

  it("uses AI denoising only when the runtime and cost budget allow it", () => {
    const report = makeReport({
      noise: {
        ...makeReport().noise,
        ...result("medium"),
      },
    });
    const ai: AiAvailability = {
      ...noAi,
      denoise: { available: true, estimatedCostPerMegapixel: 4 },
      maximumEstimatedCost: 5,
    };

    const allowed = buildRestorationPlan(
      input({ report, ai, dimensions: { width: 1000, height: 1000 } }),
    );
    expect(allowed.steps[0]?.operation).toBe("denoise");
    expect(allowed.steps[0]?.params).toMatchObject({ method: "ai" });

    const overBudget = buildRestorationPlan(
      input({
        report,
        ai: { ...ai, maximumEstimatedCost: 3 },
        dimensions: { width: 1000, height: 1000 },
      }),
    );
    expect(overBudget.steps[0]?.params).toMatchObject({ method: "bilateral" });
    expect(overBudget.steps[0]?.reason).toContain("exceeds the allowed budget");

    const noWasm = buildRestorationPlan(
      input({
        report,
        ai,
        capabilities: { ...capabilities, wasm: false },
      }),
    );
    expect(noWasm.steps[0]?.params).toMatchObject({ method: "bilateral" });
    expect(noWasm.steps[0]?.reason).toContain("WebAssembly is unavailable");
  });

  it("keeps decisions in the required processing order", () => {
    const clean = makeReport();
    const report = makeReport({
      brightness: {
        ...clean.brightness,
        ...result("medium"),
        p50: 180,
        clippedHighlightFraction: 0.08,
      },
      noise: { ...clean.noise, ...result("medium") },
      contrast: { ...clean.contrast, ...result("medium") },
      blur: { ...clean.blur, ...result("high") },
      pixelation: { ...clean.pixelation, ...result("medium") },
    });
    const ai: AiAvailability = {
      denoise: { available: true, estimatedCostPerMegapixel: 1 },
      deblur: { available: true, estimatedCostPerMegapixel: 1 },
      superResolution: { available: true, estimatedCostPerMegapixel: 1 },
      maximumEstimatedCost: 10,
    };

    const plan = buildRestorationPlan(input({ report, ai }));
    expect(plan.steps.map((step) => step.operation)).toEqual([
      "gamma",
      "denoise",
      "clahe",
      "deblur",
      "super-resolution",
    ]);
    expect(plan.steps[0]?.params).toMatchObject({ gamma: 1.6 });
    expect(plan.steps[1]?.params).toMatchObject({ method: "ai" });
    expect(plan.steps[4]?.params).toMatchObject({
      scale: 2,
      width: 200,
      height: 200,
    });
  });

  it("caps conservative strength and does not brighten dark estimates", () => {
    const clean = makeReport();
    const darkBrightness = {
      ...clean.brightness,
      ...result("medium"),
      p50: 24,
      clippedShadowFraction: 0.08,
      clippedHighlightFraction: 0,
    };
    const darkPlan = buildRestorationPlan(
      input({
        mode: "conservative",
        strength: 90,
        report: makeReport({ brightness: darkBrightness }),
      }),
    );
    expect(darkPlan.steps).toEqual([]);
    expect(darkPlan.skipped[0]?.reason).toContain("intentionally dark image");

    const brightPlan = buildRestorationPlan(
      input({
        mode: "conservative",
        strength: 90,
        report: makeReport({
          brightness: {
            ...clean.brightness,
            ...result("medium"),
            clippedHighlightFraction: 0.08,
          },
        }),
      }),
    );
    expect(brightPlan.steps[0]?.params).toMatchObject({
      strength: 0.4,
      gamma: 1.4,
    });
  });
});
