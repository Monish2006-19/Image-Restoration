import type {
  ClaheParameters,
  DenoiseParameters,
  OpenCvAdapter,
  PixelImage,
  ResizeParameters,
} from "./types";
import { RestorationError } from "./types";

interface Disposable {
  delete(): void;
}

interface CvMat extends Disposable {
  readonly data: Uint8Array;
  readonly rows: number;
  readonly cols: number;
}

interface CvSize {
  readonly width: number;
  readonly height: number;
}

interface CvClahe extends Disposable {
  apply(source: CvMat, destination: CvMat): void;
}

export interface OpenCvRuntime {
  readonly Mat: new (rows?: number, columns?: number, type?: number) => CvMat;
  readonly Size: new (width: number, height: number) => CvSize;
  readonly CV_8UC1: number;
  readonly CV_8UC3: number;
  readonly CV_8UC4: number;
  readonly COLOR_RGBA2Lab: number;
  readonly COLOR_Lab2RGBA: number;
  readonly COLOR_RGBA2RGB: number;
  readonly COLOR_RGBA2GRAY: number;
  readonly COLOR_RGB2RGBA: number;
  readonly INTER_AREA: number;
  readonly INTER_CUBIC: number;
  readonly INTER_LANCZOS4: number;
  cvtColor(source: CvMat, destination: CvMat, code: number): void;
  readonly CLAHE: new (clipLimit: number, gridSize: CvSize) => CvClahe;
  fastNlMeansDenoising?: (
    source: CvMat,
    destination: CvMat,
    h: number,
    templateWindowSize: number,
    searchWindowSize: number,
  ) => void;
  fastNlMeansDenoisingColored?: (
    source: CvMat,
    destination: CvMat,
    h: number,
    hColor: number,
    templateWindowSize: number,
    searchWindowSize: number,
  ) => void;
  GaussianBlur(
    source: CvMat,
    destination: CvMat,
    kernelSize: CvSize,
    sigmaX: number,
  ): void;
  medianBlur(source: CvMat, destination: CvMat, kernelSize: number): void;
  bilateralFilter(
    source: CvMat,
    destination: CvMat,
    diameter: number,
    sigmaColor: number,
    sigmaSpace: number,
  ): void;
  resize(
    source: CvMat,
    destination: CvMat,
    size: CvSize,
    fx: number,
    fy: number,
    interpolation: number,
  ): void;
}

type OwnMat = <T extends Disposable>(mat: T) => T;

export function withMats<T>(operation: (own: OwnMat) => T): T {
  const owned: Disposable[] = [];
  let operationFailed = false;
  let operationError: unknown;
  let result: { value: T } | undefined;
  const own: OwnMat = (mat) => {
    owned.push(mat);
    return mat;
  };

  try {
    result = { value: operation(own) };
  } catch (error) {
    operationFailed = true;
    operationError = error;
  } finally {
    const cleanupErrors: unknown[] = [];
    for (const mat of owned.reverse()) {
      try {
        mat.delete();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (cleanupErrors.length > 0) {
      if (operationFailed) {
        operationError = new AggregateError(
          [operationError, ...cleanupErrors],
          "The OpenCV operation and native object cleanup failed.",
        );
      } else {
        operationFailed = true;
        operationError = new AggregateError(
          cleanupErrors,
          "OpenCV native object cleanup failed.",
        );
      }
    }
  }

  if (operationFailed) {
    throw operationError;
  }
  if (!result) {
    throw new Error("OpenCV operation completed without a result.");
  }
  return result.value;
}

function assertImage(image: PixelImage): void {
  if (
    !Number.isInteger(image.width) ||
    !Number.isInteger(image.height) ||
    image.width <= 0 ||
    image.height <= 0 ||
    image.data.length !== image.width * image.height * 4
  ) {
    throw new RestorationError(
      "Pixel data must contain exactly four channels for every pixel.",
    );
  }
}

function makeRgbaMat(cv: OpenCvRuntime, own: OwnMat, image: PixelImage): CvMat {
  const mat = own(new cv.Mat(image.height, image.width, cv.CV_8UC4));
  mat.data.set(image.data);
  return mat;
}

function copyMatToImage(mat: CvMat, width: number, height: number): PixelImage {
  return {
    data: new Uint8ClampedArray(mat.data),
    width,
    height,
  };
}

function positiveFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number.`);
  }
}

function boundedStrength(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError("strength must be between 0 and 1.");
  }
}

function oddKernelSize(strength: number, factor: number): number {
  return Math.max(3, Math.floor(strength * factor) * 2 + 1);
}

export function createOpenCvAdapter(cv: OpenCvRuntime): OpenCvAdapter {
  return {
    nlmAvailable:
      typeof cv.fastNlMeansDenoising === "function" &&
      typeof cv.fastNlMeansDenoisingColored === "function",

    clahe(image: PixelImage, parameters: ClaheParameters): PixelImage {
      assertImage(image);
      positiveFinite(parameters.clipLimit, "clipLimit");
      positiveFinite(parameters.tileGridWidth, "tileGridWidth");
      positiveFinite(parameters.tileGridHeight, "tileGridHeight");
      if (
        !Number.isInteger(parameters.tileGridWidth) ||
        !Number.isInteger(parameters.tileGridHeight)
      ) {
        throw new RangeError("CLAHE tile-grid dimensions must be integers.");
      }

      return withMats((own) => {
        const source = makeRgbaMat(cv, own, image);
        const lab = own(new cv.Mat(image.height, image.width, cv.CV_8UC3));
        const luma = own(new cv.Mat(image.height, image.width, cv.CV_8UC1));
        const enhancedLuma = own(
          new cv.Mat(image.height, image.width, cv.CV_8UC1),
        );
        const output = own(new cv.Mat(image.height, image.width, cv.CV_8UC4));
        const grid = new cv.Size(
          parameters.tileGridWidth,
          parameters.tileGridHeight,
        );
        const clahe = own(new cv.CLAHE(parameters.clipLimit, grid));

        cv.cvtColor(source, lab, cv.COLOR_RGBA2Lab);
        for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
          luma.data[pixel] = lab.data[pixel * 3] ?? 0;
        }
        clahe.apply(luma, enhancedLuma);
        for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
          lab.data[pixel * 3] = enhancedLuma.data[pixel] ?? 0;
        }
        cv.cvtColor(lab, output, cv.COLOR_Lab2RGBA);

        const result = copyMatToImage(output, image.width, image.height);
        for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
          result.data[pixel * 4 + 3] = image.data[pixel * 4 + 3] ?? 255;
        }
        return result;
      });
    },

    denoise(image: PixelImage, parameters: DenoiseParameters): PixelImage {
      assertImage(image);
      boundedStrength(parameters.strength);
      if (parameters.strength === 0) {
        return { ...image, data: new Uint8ClampedArray(image.data) };
      }
      if (parameters.method === "nlm" && !cv.fastNlMeansDenoisingColored) {
        throw new RestorationError(
          "Non-local means denoising is unavailable in this OpenCV.js build.",
        );
      }

      return withMats((own) => {
        const rgba = makeRgbaMat(cv, own, image);
        const rgb = own(new cv.Mat(image.height, image.width, cv.CV_8UC3));
        const filtered = own(new cv.Mat(image.height, image.width, cv.CV_8UC3));
        const output = own(new cv.Mat(image.height, image.width, cv.CV_8UC4));
        cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);

        if (parameters.method === "gaussian") {
          const kernel = oddKernelSize(parameters.strength, 4);
          const sigma = parameters.strength * 4;
          const size = new cv.Size(kernel, kernel);
          cv.GaussianBlur(rgb, filtered, size, sigma);
        } else if (parameters.method === "median") {
          cv.medianBlur(rgb, filtered, oddKernelSize(parameters.strength, 4));
        } else if (parameters.method === "bilateral") {
          const diameter = oddKernelSize(parameters.strength, 4);
          cv.bilateralFilter(
            rgb,
            filtered,
            diameter,
            parameters.strength * 75,
            parameters.strength * 10,
          );
        } else {
          cv.fastNlMeansDenoisingColored?.(
            rgb,
            filtered,
            3 + parameters.strength * 12,
            3 + parameters.strength * 18,
            7,
            21,
          );
        }

        cv.cvtColor(filtered, output, cv.COLOR_RGB2RGBA);
        const result = copyMatToImage(output, image.width, image.height);
        for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
          result.data[pixel * 4 + 3] = image.data[pixel * 4 + 3] ?? 255;
        }
        return result;
      });
    },

    verifyNlmBindings(image: PixelImage): {
      grayscaleChanged: boolean;
      grayscaleValid: boolean;
      coloredChanged: boolean;
      coloredValid: boolean;
    } {
      assertImage(image);
      const grayscaleNlm = cv.fastNlMeansDenoising;
      const coloredNlm = cv.fastNlMeansDenoisingColored;
      if (!grayscaleNlm || !coloredNlm) {
        throw new RestorationError(
          "Both non-local means JavaScript bindings must be available.",
        );
      }

      return withMats((own) => {
        const rgba = makeRgbaMat(cv, own, image);
        const rgb = own(new cv.Mat(image.height, image.width, cv.CV_8UC3));
        const gray = own(new cv.Mat(image.height, image.width, cv.CV_8UC1));
        const denoisedGray = own(
          new cv.Mat(image.height, image.width, cv.CV_8UC1),
        );
        const denoisedRgb = own(
          new cv.Mat(image.height, image.width, cv.CV_8UC3),
        );
        cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
        cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
        grayscaleNlm(gray, denoisedGray, 30, 7, 21);
        coloredNlm(rgb, denoisedRgb, 6, 10, 7, 21);
        const grayscaleData = denoisedGray.data;
        const coloredData = denoisedRgb.data;
        return {
          grayscaleChanged: denoisedGray.data.some(
            (value, index) => value !== gray.data[index],
          ),
          grayscaleValid:
            denoisedGray.rows === image.height &&
            denoisedGray.cols === image.width &&
            grayscaleData.length === image.width * image.height &&
            grayscaleData.every(
              (value) => Number.isFinite(value) && value >= 0 && value <= 255,
            ),
          coloredChanged: denoisedRgb.data.some(
            (value, index) => value !== rgb.data[index],
          ),
          coloredValid:
            denoisedRgb.rows === image.height &&
            denoisedRgb.cols === image.width &&
            coloredData.length === image.width * image.height * 3 &&
            coloredData.every(
              (value) => Number.isFinite(value) && value >= 0 && value <= 255,
            ),
        };
      });
    },

    resize(image: PixelImage, parameters: ResizeParameters): PixelImage {
      assertImage(image);
      positiveFinite(parameters.width, "width");
      positiveFinite(parameters.height, "height");
      if (
        !Number.isInteger(parameters.width) ||
        !Number.isInteger(parameters.height)
      ) {
        throw new RangeError("Resize bounds must be integers.");
      }

      const scale = Math.min(
        parameters.width / image.width,
        parameters.height / image.height,
      );
      const width = Math.max(1, Math.floor(image.width * scale));
      const height = Math.max(1, Math.floor(image.height * scale));
      if (width === image.width && height === image.height) {
        return { ...image, data: new Uint8ClampedArray(image.data) };
      }

      return withMats((own) => {
        const source = makeRgbaMat(cv, own, image);
        const output = own(new cv.Mat(height, width, cv.CV_8UC4));
        const size = new cv.Size(width, height);
        const shrinking = scale < 1;
        const interpolation = shrinking
          ? cv.INTER_AREA
          : parameters.interpolation === "lanczos"
            ? cv.INTER_LANCZOS4
            : cv.INTER_CUBIC;
        cv.resize(source, output, size, 0, 0, interpolation);
        return copyMatToImage(output, width, height);
      });
    },
  };
}
