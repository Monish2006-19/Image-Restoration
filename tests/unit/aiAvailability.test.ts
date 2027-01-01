import { describe, expect, it } from "vitest";
import {
  createUnavailableAiAvailability,
  validateAiAvailability,
} from "../../src/lib/ai";

describe("AI availability validation", () => {
  it("reports no bundled AI providers with unknown costs", () => {
    expect(createUnavailableAiAvailability()).toEqual({
      denoise: { available: false, estimatedCostPerMegapixel: null },
      deblur: { available: false, estimatedCostPerMegapixel: null },
      superResolution: {
        available: false,
        estimatedCostPerMegapixel: null,
      },
      maximumEstimatedCost: 0,
    });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
    "rejects invalid per-megapixel cost %s",
    (cost) => {
      expect(() =>
        validateAiAvailability({
          ...createUnavailableAiAvailability(),
          denoise: { available: true, estimatedCostPerMegapixel: cost },
        }),
      ).toThrow(RangeError);
    },
  );

  it("rejects invalid cost budgets", () => {
    expect(() =>
      validateAiAvailability({
        ...createUnavailableAiAvailability(),
        maximumEstimatedCost: Number.NaN,
      }),
    ).toThrow(RangeError);
  });

  it("accepts finite estimates without treating them as benchmarks", () => {
    const availability = validateAiAvailability({
      ...createUnavailableAiAvailability(),
      denoise: { available: true, estimatedCostPerMegapixel: 2.5 },
      maximumEstimatedCost: 5,
    });
    expect(availability.denoise).toEqual({
      available: true,
      estimatedCostPerMegapixel: 2.5,
    });
    expect(availability.maximumEstimatedCost).toBe(5);
  });
});
