import { clahe } from "../restoration/clahe";
import { denoise } from "../restoration/denoise";
import { gammaCorrection } from "../restoration/gammaCorrection";
import type { OpenCvAdapter, PixelImage } from "../restoration/types";
import { RestorationError } from "../restoration/types";
import { unsharpMask } from "../restoration/unsharpMask";
import { validatePixelImage } from "../restoration/pixels";
import type {
  PlannedOperation,
  RestorationPlan,
  RestorationPlanStep,
} from "../routing/types";

export interface AiRestorationExecutor {
  denoise?(image: PixelImage, strength: number): Promise<PixelImage>;
  deblur?(image: PixelImage, strength: number): Promise<PixelImage>;
  superResolution?(
    image: PixelImage,
    parameters: { width: number; height: number; scale: 2 },
  ): Promise<PixelImage>;
}

export interface RestorationExecutionDependencies {
  readonly loadOpenCvAdapter?: () => Promise<OpenCvAdapter>;
  readonly ai?: AiRestorationExecutor;
}

export interface RestorationExecutionResult {
  readonly image: PixelImage;
  readonly appliedOperations: readonly PlannedOperation[];
}

export async function executeRestorationPlan(
  source: PixelImage,
  plan: RestorationPlan,
  dependencies: RestorationExecutionDependencies = {},
): Promise<RestorationExecutionResult> {
  validatePixelImage(source);

  let image: PixelImage = {
    data: new Uint8ClampedArray(source.data),
    width: source.width,
    height: source.height,
  };
  const appliedOperations: PlannedOperation[] = [];
  let adapterPromise: Promise<OpenCvAdapter> | undefined;

  const getOpenCvAdapter = async (): Promise<OpenCvAdapter> => {
    if (!dependencies.loadOpenCvAdapter) {
      throw new RestorationError(
        "This restoration plan requires OpenCV.js, but no adapter loader was provided.",
      );
    }
    adapterPromise ??= dependencies.loadOpenCvAdapter();
    return adapterPromise;
  };

  for (const step of plan.steps) {
    image = await executeStep(image, step, getOpenCvAdapter, dependencies.ai);
    validatePixelImage(image);
    appliedOperations.push(step.operation);
  }

  return { image, appliedOperations };
}

async function executeStep(
  image: PixelImage,
  step: RestorationPlanStep,
  getOpenCvAdapter: () => Promise<OpenCvAdapter>,
  ai: AiRestorationExecutor | undefined,
): Promise<PixelImage> {
  switch (step.operation) {
    case "gamma":
      return gammaCorrection(image, {
        strength: step.params.strength,
      }).image;
    case "denoise":
      if (step.params.method === "ai") {
        if (!ai?.denoise) {
          throw new RestorationError(
            "The plan selected AI denoising, but no local AI denoiser is available.",
          );
        }
        return ai.denoise(image, step.params.strength);
      }
      return denoise(
        image,
        { method: "bilateral", strength: step.params.strength },
        await getOpenCvAdapter(),
      ).image;
    case "clahe":
      return clahe(image, step.params, await getOpenCvAdapter()).image;
    case "unsharp-mask":
      return unsharpMask(image, step.params).image;
    case "deblur":
      if (!ai?.deblur) {
        throw new RestorationError(
          "The plan selected AI deblurring, but no local AI deblurrer is available.",
        );
      }
      return ai.deblur(image, step.params.strength);
    case "super-resolution":
      if (!ai?.superResolution) {
        throw new RestorationError(
          "The plan selected AI super-resolution, but no local AI upscaler is available.",
        );
      }
      return ai.superResolution(image, step.params);
  }
}
