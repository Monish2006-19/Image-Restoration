# Known limitations and verification checklist

These are documented browser-test skips and verification gaps. Track the M2
and M3 follow-up under checklist items B5, B6, and B8 as applicable.

## M2: Firefox high-resolution memory tests

The 24 MP decode/analysis test and 30 MP downscale test in
`tests/e2e/decoding-memory.spec.ts` skip Firefox. The current high-resolution
memory gate runs in Chromium and WebKit; Firefox behavior at these sizes is
unverified. Revisit it at the M8 memory guard before claiming Firefox coverage.
Both skips have a `test.skip` condition and an adjacent code comment.

## M3: WebKit IndexedDB Blob persistence

The storage reload/delete test in `tests/e2e/storage.spec.ts` skips WebKit
because Playwright's ephemeral WebKit context cannot persist Blob/File values
in IndexedDB. This is a test-environment limitation, not evidence that normal
Safari persistence works or fails. The real-device check remains: in a normal
persistent Safari profile, save a job, reload, close and reopen the tab, verify
the image Blobs, and record the result of an explicit persistence request. The
skip is guarded by `test.skip` and has an adjacent code comment.

## M5: OpenCV.js build verification

The OpenCV worker test skips when the generated `public/opencv` assets are
absent. The custom build is produced by `.github/workflows/opencv-build.yml`;
the source checkout on this Windows host has no Emscripten, CMake, or Docker,
so the WebAssembly build and Chromium execution remain unverified locally. Do
not claim the custom build works or record a binary size until that workflow
completes successfully. The skip is explicit in
`tests/e2e/opencv-worker.spec.ts`.
