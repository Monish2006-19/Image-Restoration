import type { DegradationReport } from "../detection/types";
import type { AiAvailability } from "../routing/types";
import type { PixelImage } from "../restoration/types";
import type {
  OperationToggles,
  RestorationMode,
  RestorationPlan,
  PlannedOperation,
} from "../routing/types";

export interface RestorationWorkerRequest {
  readonly type: "restore";
  readonly requestId: string;
  readonly image: PixelImage;
  readonly sourceFormat: string;
  readonly mode: RestorationMode;
  readonly strength: number;
  readonly toggles: OperationToggles;
}

export type RestorationWorkerResponse =
  | {
      readonly type: "complete";
      readonly requestId: string;
      readonly image: PixelImage;
      readonly report: DegradationReport;
      readonly aiAvailability: AiAvailability;
      readonly plan: RestorationPlan;
      readonly appliedOperations: readonly PlannedOperation[];
    }
  | {
      readonly type: "error";
      readonly requestId: string;
      readonly error: string;
    };
