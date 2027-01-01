import { describe, expect, it, vi } from "vitest";
import {
  executeRestorationPlan,
  type RestorationExecutionDependencies,
} from "../../src/lib/pipeline";
import type { OpenCvAdapter, PixelImage } from "../../src/lib/restoration";
import { RestorationError } from "../../src/lib/restoration";
import type { RestorationPlan } from "../../src/lib/routing";

const source: PixelImage = {
  data: new Uint8ClampedArray([120, 120, 120, 255, 180, 180, 180, 255]),
  width: 2,
  height: 1,
};

function clone(image: PixelImage): PixelImage {
  return {
    data: new Uint8ClampedArray(image.data),
    width: image.width,
    height: image.height,
  };
}

const adapter: OpenCvAdapter = {
  nlmAvailable: false,
  clahe: (image) => clone(image),
  denoise: (image) => clone(image),
  resize: (image, parameters) => ({
    data: new Uint8ClampedArray(parameters.width * parameters.height * 4),
    width: parameters.width,
    height: parameters.height,
  }),
  verifyNlmBindings: () => ({
    grayscaleChanged: false,
    grayscaleValid: true,
    coloredChanged: false,
    coloredValid: true,
  }),
};

const plan: RestorationPlan = {
  steps: [
    {
      operation: "gamma",
      params: { strength: 0.5, gamma: 1.5 },
      reason: "test gamma",
    },
    {
      operation: "unsharp-mask",
      params: {
        radius: 1.5,
        amount: 0.5,
        threshold: 4,
        maxOvershoot: 16,
      },
      reason: "test sharpen",
    },
  ],
  skipped: [],
  warnings: [],
};

describe("executeRestorationPlan", () => {
  it("applies steps sequentially and preserves the source image", async () => {
    const original = new Uint8ClampedArray(source.data);
    const result = await executeRestorationPlan(source, plan);

    expect(result.appliedOperations).toEqual(["gamma", "unsharp-mask"]);
    expect(result.image.data).not.toEqual(source.data);
    expect(source.data).toEqual(original);
  });

  it("loads the OpenCV adapter only for operations that need it", async () => {
    const loadOpenCvAdapter = vi.fn(async () => adapter);
    const cvPlan: RestorationPlan = {
      steps: [
        {
          operation: "denoise",
          params: { method: "bilateral", strength: 0.5 },
          reason: "test denoise",
        },
        {
          operation: "clahe",
          params: { clipLimit: 2, tileGridWidth: 8, tileGridHeight: 8 },
          reason: "test contrast",
        },
      ],
      skipped: [],
      warnings: [],
    };
    const dependencies: RestorationExecutionDependencies = {
      loadOpenCvAdapter,
    };

    const result = await executeRestorationPlan(source, cvPlan, dependencies);
    expect(loadOpenCvAdapter).toHaveBeenCalledTimes(1);
    expect(result.appliedOperations).toEqual(["denoise", "clahe"]);
  });

  it("fails explicitly if a plan selects AI without a local executor", async () => {
    const aiPlan: RestorationPlan = {
      steps: [
        {
          operation: "denoise",
          params: { method: "ai", strength: 0.5 },
          reason: "test AI route",
        },
      ],
      skipped: [],
      warnings: [],
    };

    await expect(executeRestorationPlan(source, aiPlan)).rejects.toThrow(
      RestorationError,
    );
    expect(source.data).toEqual(
      new Uint8ClampedArray([120, 120, 120, 255, 180, 180, 180, 255]),
    );
  });
});
