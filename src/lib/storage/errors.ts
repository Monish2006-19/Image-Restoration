export class StorageQuotaError extends Error {
  constructor(options?: ErrorOptions) {
    super(
      "Browser storage is full. Export or delete saved jobs, then try again.",
      options,
    );
    this.name = "StorageQuotaError";
  }
}

export class StorageApiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageApiUnavailableError";
  }
}

export class StorageArchiveError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageArchiveError";
  }
}

export class ThumbnailGenerationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ThumbnailGenerationError";
  }
}
