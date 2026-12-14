// Tune these provisional decision thresholds and measurement parameters in M10.
export const DETECTOR_THRESHOLDS = {
  calibrated: false,
  blur: { detected: 0.62, medium: 0.4, high: 0.78 },
  noise: { detected: 0.3, medium: 0.24, high: 0.6 },
  brightness: { detected: 0.35, medium: 0.25, high: 0.7 },
  contrast: { detected: 0.35, medium: 0.25, high: 0.65 },
  pixelation: { detected: 0.35, medium: 0.25, high: 0.65 },
  compression: { detected: 0.35, medium: 0.25, high: 0.65 },
} as const;

export const DETECTOR_PARAMETERS = {
  blur: { detailFloor: 0.004, energyScale: 0.07 },
  noise: {
    flatPatchGradientLimit: 0.035,
    flatPatchRangeLimit: 0.3,
    scoreScale: 0.09,
    baseline: 0.004,
    madMultiplier: 1.4826,
    residualVarianceFactor: 1.125,
  },
  brightness: {
    shadowClipLuma: 5,
    highlightClipLuma: 250,
    minimumRobustRange: 1,
    clippingMultiplier: 2,
  },
  contrast: {
    standardDeviationScale: 110,
    rangeScale: 230,
    entropyScale: 7,
    standardDeviationWeight: 0.45,
    rangeWeight: 0.35,
    entropyWeight: 0.2,
  },
  pixelation: { minimumBlockSize: 2, maximumBlockSize: 32, excessScale: 0.04 },
  compression: {
    blockSize: 8,
    strongEdgeThreshold: 0.12,
    ringingRadius: 3,
    boundaryWeight: 0.75,
    ringingWeight: 0.25,
  },
} as const;
