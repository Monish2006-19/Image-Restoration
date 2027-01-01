import { cloneImage, makeResult, validatePixelImage } from "./pixels";
import type {
  PixelImage,
  RestorationResult,
  UnsharpMaskParameters,
} from "./types";

function validate(parameters: UnsharpMaskParameters): void {
  if (!Number.isFinite(parameters.radius) || parameters.radius <= 0) {
    throw new RangeError("radius must be a positive finite number.");
  }
  if (!Number.isFinite(parameters.amount) || parameters.amount < 0) {
    throw new RangeError("amount must be a non-negative finite number.");
  }
  if (!Number.isFinite(parameters.threshold) || parameters.threshold < 0) {
    throw new RangeError("threshold must be a non-negative finite number.");
  }
  if (
    parameters.maxOvershoot !== undefined &&
    (!Number.isFinite(parameters.maxOvershoot) || parameters.maxOvershoot < 0)
  ) {
    throw new RangeError("maxOvershoot must be a non-negative finite number.");
  }
}

function makeKernel(radius: number): number[] {
  const extent = Math.max(1, Math.ceil(radius));
  const sigma = Math.max(0.5, radius / 2);
  const kernel: number[] = [];
  let total = 0;

  for (let offset = -extent; offset <= extent; offset += 1) {
    const weight = Math.exp(-(offset * offset) / (2 * sigma * sigma));
    kernel.push(weight);
    total += weight;
  }

  return kernel.map((weight) => weight / total);
}

function blurLuma(image: PixelImage, radius: number): Float32Array {
  const length = image.width * image.height;
  const source = new Float32Array(length);
  const intermediate = new Float32Array(length);
  const output = new Float32Array(length);
  const kernel = makeKernel(radius);
  const extent = (kernel.length - 1) / 2;

  for (let pixel = 0; pixel < length; pixel += 1) {
    const offset = pixel * 4;
    source[pixel] =
      0.2126 * (image.data[offset] ?? 0) +
      0.7152 * (image.data[offset + 1] ?? 0) +
      0.0722 * (image.data[offset + 2] ?? 0);
  }

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let total = 0;
      for (let step = -extent; step <= extent; step += 1) {
        const sourceX = Math.min(image.width - 1, Math.max(0, x + step));
        const index = y * image.width + sourceX;
        total += (source[index] ?? 0) * (kernel[step + extent] ?? 0);
      }
      intermediate[y * image.width + x] = total;
    }
  }

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let total = 0;
      for (let step = -extent; step <= extent; step += 1) {
        const sourceY = Math.min(image.height - 1, Math.max(0, y + step));
        const index = sourceY * image.width + x;
        total += (intermediate[index] ?? 0) * (kernel[step + extent] ?? 0);
      }
      output[y * image.width + x] = total;
    }
  }

  return output;
}

export function unsharpMask(
  image: PixelImage,
  parameters: UnsharpMaskParameters,
): RestorationResult {
  validatePixelImage(image);
  validate(parameters);
  if (parameters.amount === 0) {
    return makeResult(cloneImage(image), {
      operation: "unsharp-mask",
      parameters: {
        radius: parameters.radius,
        amount: 0,
        threshold: parameters.threshold,
        maxOvershoot: parameters.maxOvershoot ?? 32,
      },
    });
  }

  const blurred = blurLuma(image, parameters.radius);
  const output = cloneImage(image);
  const maxOvershoot = parameters.maxOvershoot ?? 32;

  for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
    const offset = pixel * 4;
    const sourceLuma =
      0.2126 * (image.data[offset] ?? 0) +
      0.7152 * (image.data[offset + 1] ?? 0) +
      0.0722 * (image.data[offset + 2] ?? 0);
    let delta = sourceLuma - (blurred[pixel] ?? sourceLuma);
    if (Math.abs(delta) < parameters.threshold) {
      delta = 0;
    }
    const correction = Math.max(
      -maxOvershoot,
      Math.min(maxOvershoot, delta * parameters.amount),
    );

    for (let channel = 0; channel < 3; channel += 1) {
      output.data[offset + channel] = Math.max(
        0,
        Math.min(
          255,
          Math.round((image.data[offset + channel] ?? 0) + correction),
        ),
      );
    }
  }

  return makeResult(output, {
    operation: "unsharp-mask",
    parameters: {
      radius: parameters.radius,
      amount: parameters.amount,
      threshold: parameters.threshold,
      maxOvershoot,
    },
  });
}
