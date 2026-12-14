export type EstimatedSeverity = "low" | "medium" | "high";

export interface AnalysisPixelData {
  readonly data: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
}

export interface DegradationResult {
  readonly detected: boolean;
  readonly score: number;
  readonly severity: EstimatedSeverity;
  readonly explanation: string;
  readonly calibrated: boolean;
}

export interface BlurResult extends DegradationResult {
  readonly laplacianVariance: number;
  readonly gradientEnergy: number;
}

export interface NoiseResult extends DegradationResult {
  readonly estimatedNoiseSigma: number;
  readonly flatSampleCount: number;
}

export interface BrightnessResult extends DegradationResult {
  readonly meanLuma: number;
  readonly p5: number;
  readonly p50: number;
  readonly p95: number;
  readonly clippedShadowFraction: number;
  readonly clippedHighlightFraction: number;
}

export interface ContrastResult extends DegradationResult {
  readonly standardDeviation: number;
  readonly p2ToP98Range: number;
  readonly histogramEntropy: number;
}

export interface PixelationResult extends DegradationResult {
  readonly candidateBlockSize: number | null;
  readonly gridEnergyRatio: number;
}

export interface CompressionResult extends DegradationResult {
  readonly sourceFormat: string;
  readonly blockBoundaryDiscontinuity: number;
  readonly ringingScore: number;
}

export interface DegradationReport {
  readonly blur: BlurResult;
  readonly noise: NoiseResult;
  readonly brightness: BrightnessResult;
  readonly contrast: ContrastResult;
  readonly pixelation: PixelationResult;
  readonly compression: CompressionResult;
}
