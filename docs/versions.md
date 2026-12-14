# Pinned package versions

Checked against npm registry package metadata on **2026-12-14**. Every pinned
version was published at least 14 days before the check date. For packages
added later, an older stable release was selected when the latest release was
less than 14 days old. Exact versions are pinned in `package.json`; the
lockfile pins the resolved dependency tree.

| Package                |   Version | Published  |
| ---------------------- | --------: | ---------- |
| `vite`                 |   `8.4.0` | 2026-11-26 |
| `react`                |  `19.3.1` | 2026-10-14 |
| `react-dom`            |  `19.3.1` | 2026-10-14 |
| `typescript`           |   `6.0.3` | 2026-04-16 |
| `@vitejs/plugin-react` |   `6.3.0` | 2026-11-09 |
| `tailwindcss`          |   `4.3.5` | 2026-11-06 |
| `@tailwindcss/vite`    |   `4.3.5` | 2026-11-06 |
| `shadcn`               |  `4.23.1` | 2026-11-25 |
| `lucide-react`         |  `1.84.0` | 2026-11-29 |
| `clsx`                 |   `2.1.1` | 2024-04-23 |
| `tailwind-merge`       |   `3.7.1` | 2026-11-19 |
| `dexie`                |   `4.4.7` | 2026-10-19 |
| `fflate`               |   `0.8.3` | 2026-05-16 |
| `onnxruntime-web`      |  `1.31.1` | 2026-10-26 |
| `eslint`               | `10.16.0` | 2026-11-27 |
| `@eslint/js`           |  `10.0.1` | 2026-02-06 |
| `typescript-eslint`    |  `8.74.0` | 2026-11-23 |
| `globals`              | `17.14.0` | 2026-11-01 |
| `prettier`             |  `3.10.1` | 2026-11-12 |
| `vitest`               |   `5.1.2` | 2026-11-25 |
| `@playwright/test`     |  `1.65.1` | 2026-11-13 |
| `fake-indexeddb`       |   `6.2.8` | 2026-11-08 |
| `@types/react`         |  `19.3.3` | 2026-11-25 |
| `@types/react-dom`     |  `19.3.0` | 2026-09-09 |
| `@types/node`          | `26.6.11` | 2026-11-26 |
| `wrangler`             | `4.169.1` | 2026-11-29 |
| `ws` override          |  `8.23.0` | 2026-11-12 |

OpenCV.js is not added as a package: the project calls for a custom minimal
build, which should be added only when that build is prepared and verified.

`wrangler@4.169.1` is a time-boxed deployment pin. Its transitive `ws` version
is overridden to `8.23.0`, the patched release for GHSA-37g9-w4hg-h9qr; the
override keeps `npm audit` clean while preserving the 14-day release-age
policy. Wrangler `4.173.1` was published 2026-12-10 and must not be used until
it is at least 14 days old (recheck on or after 2026-12-25 local time), then
upgrade to a current audited Wrangler release and remove this exception.
