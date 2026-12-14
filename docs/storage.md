# Local storage

The storage module keeps image Blobs and job records in a versioned Dexie
database backed by IndexedDB. It does not encode images as Base64, use
`localStorage`, or send data to a server. Images are inserted as new records
inside the same transaction as their job; the module exposes no image-update
method. Deleting a job intentionally deletes its associated original, restored
image, and thumbnail together.

`saveJob` validates the original and restored image headers against the M2
15 MiB/48-megapixel limits, then generates a PNG thumbnail whose longest side
is at most 256 pixels. It uses `createImageBitmap` with EXIF orientation and a
canvas encoder. A thumbnail or transaction failure rejects the save; failed
quota-limited writes roll back without replacing existing jobs.
`StorageQuotaError` provides the user-facing message: “Browser storage is full.
Export or delete saved jobs, then try again.”

`listJobs` is one-based and returns newest-first pages. Preferences are stored
as JSON-compatible values. `getUsage` reads `navigator.storage.estimate()`;
`requestPersistence` explicitly calls `navigator.storage.persist()` only when
the caller requests it; it is not called during initialization. Browsers can
deny persistent storage, and the API returns `false` when unsupported or
denied.

The browser storage test saves an entry, reloads the page, reads and decodes the
original, restored image, and thumbnail, then deletes the job and verifies its
image records are gone. It runs in Chromium and Firefox.

On 2026-12-14, a manual check against merged `main` in Chrome Guest used the
storage service from DevTools to save a generated 64x32 PNG, reload the page,
and read and decode the original, restored image, and thumbnail. The job and
all three PNG Blobs survived reload and decoded at 64x32. Deleting the job
returned `true`; the job and all three image records were then absent, and the
history count was zero. This verified reload within a Guest session, not
retention after closing the browser. The app does not yet have a history UI, so
this exercised the storage API directly rather than a user-facing save flow.

## History archives

`exportHistoryZip` returns an `application/zip` Blob containing a versioned JSON
manifest and the original image, restored image, and thumbnail bytes as separate
entries. ZIP import validates the manifest against the storage record schema,
checks entry paths and image references, and runs every image through the M2
`validateFile` checks before opening a write transaction. Imported images must
have a supported signature, be at most 15 MiB and 48 megapixels, and imported
thumbnails must also meet the 256-pixel bound. Imported IDs are regenerated so
existing history is never overwritten. The importer accepts archives up to
256 MiB, limits expanded entries to 512 MiB, and rejects archives with more
than 10,000 entries to bound untrusted archive resource use. Preferences are
not included in the history archive.

The ZIP dependency is `fflate` 0.8.3 (MIT). It was selected for its small
tree-shakable ZIP implementation and stream-oriented archive parsing; its
installed package includes no native or server dependency. `fake-indexeddb`
6.2.8 (Apache-2.0) is a development-only IndexedDB implementation for unit
tests. Package metadata and licenses were checked on 2026-12-14; release
timestamps were 2026-05-16 for `fflate` 0.8.3 and 2026-11-08 for
`fake-indexeddb` 6.2.8. Bundle impact has not been measured.

Playwright's non-persistent WebKit context cannot store Blob/File values in
IndexedDB (see [Playwright issue #42795](https://github.com/microsoft/playwright/issues/42795),
which references WebKit bug 156347). The browser storage round trip therefore
runs in Chromium and Firefox; Dexie behavior is also covered with
`fake-indexeddb`. Normal persistent Safari storage was not verified here.

## Remaining real-device check

On a Mac or iPhone using a normal persistent Safari profile, save a job, reload,
close and reopen the tab, and confirm the job and all three image Blobs remain
readable. Also explicitly call `requestPersistence()` from a user action and
record its result. These checks were not run in this environment; browser
storage retention and eviction behavior remain device-dependent.
