import type { Capabilities } from "../capabilities/capabilities";
import type { DegradationReport } from "../detection/types";

export type RestorationMode = "conservative" | "balanced" | "strong";

export type PlannedOperation =
  | "gamma"
  | "denoise"
  | "clahe"
  | "unsharp-mask"
  | "deblur"
  | "super-resolution";

export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
}

export interface AiOperationAvailability {
  readonly available: boolean;
  readonly estimatedCostPerMegapixel: number | null;
}

export interface AiAvailability {
  readonly denoise: AiOperationAvailability;
  readonly deblur: AiOperationAvailability;
  readonly superResolution: AiOperationAvailability;
  readonly maximumEstimatedCost: number;
}

export interface OperationToggles {
  readonly brightness: boolean;
  readonly denoise: boolean;
  readonly contrast: boolean;
  readonly sharpen: boolean;
  readonly deblur: boolean;
  readonly superResolution: boolean;
}

export interface RoutingInput {
  readonly report: DegradationReport;
  readonly dimensions: ImageDimensions;
  readonly mode: RestorationMode;
  readonly strength: number;
  readonly capabilities: Capabilities;
  readonly toggles: OperationToggles;
  readonly ai: AiAvailability;
}

export type RestorationPlanStep =
  | {
      readonly operation: "gamma";
      readonly params: {
        readonly strength: number;
        readonly gamma: number;
      };
      readonly reason: string;
    }
  | {
      readonly operation: "denoise";
      readonly params: {
        readonly method: "ai" | "bilateral";
        readonly strength: number;
      };
      readonly reason: string;
    }
  | {
      readonly operation: "clahe";
      readonly params: {
        readonly clipLimit: number;
        readonly tileGridWidth: number;
        readonly tileGridHeight: number;
      };
      readonly reason: string;
    }
  | {
      readonly operation: "unsharp-mask";
      readonly params: {
        readonly radius: number;
        readonly amount: number;
        readonly threshold: number;
        readonly maxOvershoot: number;
      };
      readonly reason: string;
    }
  | {
      readonly operation: "deblur";
      readonly params: {
        readonly strength: number;
      };
      readonly reason: string;
    }
  | {
      readonly operation: "super-resolution";
      readonly params: {
        readonly scale: 2;
        readonly width: number;
        readonly height: number;
      };
      readonly reason: string;
    };

export interface SkippedOperation {
  readonly operation: PlannedOperation;
  readonly reason: string;
}

export interface RestorationPlan {
  readonly steps: readonly RestorationPlanStep[];
  readonly skipped: readonly SkippedOperation[];
  readonly warnings: readonly string[];
}
