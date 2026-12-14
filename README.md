# Intelligent Image Restoration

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
npx playwright install chromium
npm run test:e2e
npm run build
```

## Technology

- Vite, React, and strict TypeScript
- Tailwind CSS, shadcn/ui configuration, and Lucide
- Dexie and ONNX Runtime Web dependencies for future local browser-side work
- Vitest and Playwright

Heavy processing belongs in Web Workers. Core logic belongs in `src/lib` and
must remain pure TypeScript without React imports. No classical filter should
be described as AI, and heuristic scores should be called estimated severity.
Original images must not be modified or overwritten.
