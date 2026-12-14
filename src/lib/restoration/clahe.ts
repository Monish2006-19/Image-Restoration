import { makeResult, validatePixelImage } from "./pixels";
import type {
  ClaheParameters,
  OpenCvAdapter,
  PixelImage,
  RestorationResult,
} from "./types";

export function clahe(
  image: PixelImage,
  parameters: ClaheParameters,
  adapter: OpenCvAdapter,
): RestorationResult {
  validatePixelImage(image);
  const output = adapter.clahe(image, parameters);
  return makeResult(output, {
    operation: "clahe",
    parameters: {
      clipLimit: parameters.clipLimit,
      tileGridWidth: parameters.tileGridWidth,
      tileGridHeight: parameters.tileGridHeight,
    },
  });
}
