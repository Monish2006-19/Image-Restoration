# Image-Restoration

A browser-only, local-first image restoration application. Images are intended
to remain on the device; this project has no backend, accounts, or database
server. The production build is a static site in `dist/`.

## Requirements

- Node.js 22.12.0 or newer
- npm 11 or newer

## Setup

```powershell
npm ci
npm run dev
```

Open the local URL printed by Vite.

## Checks

```powershell
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
```

`npm run test:e2e` builds the app and runs Playwright against Vite's preview
server in Chromium, Firefox, and WebKit. Install their browsers once with
`npx playwright install chromium firefox webkit`.

## Cross-origin isolation

The app's Cloudflare Pages headers are in `public/_headers`; Vite applies the
same COOP and COEP headers in development and preview. Other hosting must send
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` for the app to use shared WebAssembly
memory. COEP also requires any cross-origin resources to permit embedding.
Models are cached for one hour with stale revalidation, and WebAssembly files
for one day.

Image input limits, supported formats, and browser orientation verification are
documented in [`docs/decoding.md`](./docs/decoding.md).
The local IndexedDB model, quota handling, and history archive format are
documented in [`docs/storage.md`](./docs/storage.md).
The deterministic restoration filters and their parameter mappings are
documented in [`docs/restoration.md`](./docs/restoration.md). The pinned
OpenCV.js build and worker verification are described in
[`docs/opencv-build.md`](./docs/opencv-build.md).

## Technology

- Vite, React, and strict TypeScript
- Tailwind CSS, shadcn/ui configuration, and Lucide
- Dexie and ONNX Runtime Web dependencies for future local browser-side work
- Vitest and Playwright

Heavy processing belongs in Web Workers. Core logic belongs in `src/lib` and
must remain pure TypeScript without React imports. No classical filter should
be described as AI, and heuristic scores should be called estimated severity.
Original images must not be modified or overwritten.
