export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export type JsonObject = { [key: string]: JsonValue };

export type ImageKind = "original" | "restored" | "thumbnail";

export interface StoredImage {
  readonly id: string;
  readonly blob: Blob;
  readonly kind: ImageKind;
  readonly createdAt: Date;
}

export interface StoredJob {
  id: string;
  originalId: string;
  restoredId: string | null;
  thumbId: string;
  report: JsonValue | null;
  plan: JsonValue | null;
  appliedMethods: string[];
  skippedMethods: string[];
  warnings: string[];
  processingTimeMs: number | null;
  dimensions: JsonObject | null;
  settings: JsonObject;
  createdAt: Date;
}

export interface StoredPreference {
  key: string;
  value: JsonValue;
}

export interface SaveJobInput {
  original: Blob;
  restored?: Blob;
  report?: JsonValue | null;
  plan?: JsonValue | null;
  appliedMethods?: string[];
  skippedMethods?: string[];
  warnings?: string[];
  processingTimeMs?: number | null;
  dimensions?: JsonObject | null;
  settings?: JsonObject;
  createdAt?: Date;
}

export interface ListedJobs {
  jobs: StoredJob[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StorageUsage {
  usage: number | null;
  quota: number | null;
}

export interface ListJobsOptions {
  page?: number;
  pageSize?: number;
}

export interface ExportManifestImage {
  id: string;
  kind: ImageKind;
  createdAt: string;
  mimeType: string;
  path: string;
}

export interface ExportManifestJob extends Omit<StoredJob, "createdAt"> {
  createdAt: string;
}

export interface ExportManifest {
  format: "intelligent-image-restoration-history";
  version: 1;
  images: ExportManifestImage[];
  jobs: ExportManifestJob[];
}
