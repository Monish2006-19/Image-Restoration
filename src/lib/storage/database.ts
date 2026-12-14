import Dexie, { type Table } from "dexie";
import type { StoredImage, StoredJob, StoredPreference } from "./types";

export const DEFAULT_DATABASE_NAME = "intelligent-image-restoration";

export class StorageDatabase extends Dexie {
  images!: Table<StoredImage, string>;
  jobs!: Table<StoredJob, string>;
  prefs!: Table<StoredPreference, string>;

  constructor(name = DEFAULT_DATABASE_NAME) {
    super(name);
    this.version(1).stores({
      images: "id, kind, createdAt",
      jobs: "id, originalId, createdAt",
      prefs: "key",
    });
  }
}
