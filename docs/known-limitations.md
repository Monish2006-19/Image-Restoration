# Known limitations and verification checklist

These are intentional, explicit browser-test skips, not M4 failures. Track
their follow-up under checklist items B5, B6, and B8 as applicable.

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
