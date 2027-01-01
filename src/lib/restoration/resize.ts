import { makeResult, validatePixelImage } from "./pixels";
import type {
  OpenCvAdapter,
  PixelImage,
  ResizeParameters,
  RestorationResult,
} from "./types";

export function resize(
  image: PixelImage,
  parameters: ResizeParameters,
  adapter: OpenCvAdapter,
): RestorationResult {
  validatePixelImage(image);
  const output = adapter.resize(image, parameters);
  const scale = Math.min(
    parameters.width / image.width,
    parameters.height / image.height,
  );
  return makeResult(output, {
    operation: "resize",
    parameters: {
      width: parameters.width,
      height: parameters.height,
      interpolation: scale < 1 ? "area" : (parameters.interpolation ?? "cubic"),
    },
  });
}
