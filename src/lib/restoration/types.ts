export interface PixelImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RestorationMetadata {
  operation: "gamma" | "clahe" | "denoise" | "unsharp-mask" | "resize";
  parameters: Record<string, number | string | boolean>;
  outputWidth: number;
  outputHeight: number;
}

export interface RestorationResult {
  image: PixelImage;
  metadata: RestorationMetadata;
}

export interface ClaheParameters {
  clipLimit: number;
  tileGridWidth: number;
  tileGridHeight: number;
}

export type DenoiseMethod = "gaussian" | "median" | "bilateral" | "nlm";

export interface DenoiseParameters {
  method: DenoiseMethod;
  strength: number;
}

export interface UnsharpMaskParameters {
  radius: number;
  amount: number;
  threshold: number;
  maxOvershoot?: number;
}

export interface ResizeParameters {
  width: number;
  height: number;
  interpolation?: "cubic" | "lanczos";
}

export interface OpenCvAdapter {
  readonly nlmAvailable: boolean;
  clahe(image: PixelImage, parameters: ClaheParameters): PixelImage;
  denoise(image: PixelImage, parameters: DenoiseParameters): PixelImage;
  resize(image: PixelImage, parameters: ResizeParameters): PixelImage;
  verifyNlmBindings(image: PixelImage): {
    grayscaleChanged: boolean;
    grayscaleValid: boolean;
    coloredChanged: boolean;
    coloredValid: boolean;
  };
}

export class RestorationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestorationError";
  }
}
