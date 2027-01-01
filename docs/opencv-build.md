# OpenCV.js build

## Pinned sources and build

The GitHub Actions workflow builds OpenCV.js from OpenCV
[`4.12.0`](https://github.com/opencv/opencv/releases/tag/4.12.0),
commit `49486f61fb25722cbcf586b7f4320921d46fb38e` (released 2025-07-02),
with Emscripten SDK
[`3.1.74`](https://github.com/emscripten-core/emsdk/tree/3.1.74),
commit `3d6d8ee910466516a53e665b86458faa81dae9ba` (dated 2024-12-14).
The [OpenCV NLM API reference](https://docs.opencv.org/4.12.0/d1/d79/group__photo__denoise.html)
documents the pinned release's grayscale and colored NLM functions.

The build uses `platforms/js/build_js.py` with these options:

```text
--build_wasm
--disable_single_file
--build_flags="-s EXPORT_ES6=1"
-DBUILD_LIST=core,imgproc,photo,js
-DBUILD_TESTS=OFF
-DBUILD_PERF_TESTS=OFF
-DBUILD_EXAMPLES=OFF
-DBUILD_opencv_apps=OFF
-DWITH_OPENCL=OFF
```

`scripts/opencv/extend-photo-whitelist.py` adds and verifies the
`fastNlMeansDenoising` and `fastNlMeansDenoisingColored` photo bindings before
configuration. The ES-module output is loaded by a module Web Worker. The
separate `.wasm` file is served from `/vendor/opencv/` beside `opencv.js`.
Build outputs and the upstream `LICENSE` are copied to
`public/vendor/opencv/`; generated binaries and build directories are not
committed.

## Successful CI verification

The fix was pushed as commit
[`e6b7259022674a475fecb370c8db144ad33e38be`](https://github.com/Monish2006-19/Image-Restoration/commit/e6b7259022674a475fecb370c8db144ad33e38be).
The OpenCV workflow passed in 4m 11s:

- [OpenCV build and browser-worker verification run 49347012395](https://github.com/Monish2006-19/Image-Restoration/actions/runs/49347012395)
- [General CI run 49347012391](https://github.com/Monish2006-19/Image-Restoration/actions/runs/49347012391) passed typecheck, lint, unit tests, and build.
- OpenCV build: 3m 14s; Chromium installation: 24s; worker verification: 6s.
- Playwright reported `1 passed`; its assertions check that CLAHE and grayscale,
  colored, and adapter NLM outputs change, retain the expected dimensions, and
  contain valid byte values.
- Worker timings from the successful Actions run: CLAHE 2.835 ms, grayscale
  and colored NLM bindings together 102.36 ms, adapter NLM 5.22 ms.

The successful run uploaded artifact
`opencv-js-4.12.0-e6b7259022674a475fecb370c8db144ad33e38be`, retained for one
day. Its files are:

| File             |            Size | SHA-256                                                            |
| ---------------- | --------------: | ------------------------------------------------------------------ |
| `opencv.js`      |   136,516 bytes | `15dd394635e9ddedb67f7d74764c285eec9c7eb541c3b3c7b3025333fae87c23` |
| `opencv_js.wasm` | 3,346,747 bytes | `d5d6afdc98133534ce3ec6cfe4b5550783ca1c6f6d38b6db570eb9abee7daec4` |

Combined binary size is 3,483,263 bytes. Each file is below Cloudflare Pages'
25 MiB per-file limit. The downloaded artifact's `LICENSE` begins with the
Apache License, Version 2.0; it is copied alongside the generated files.

## Current production build

The production workflow built and deployed commit
`61876d300bf56df6e256a3a66125e3eb53e2baff` in
[run 53177588349](https://github.com/Monish2006-19/Image-Restoration/actions/runs/53177588349).
The generated files are copied into `public/vendor/opencv/`, included in the
Vite `dist/` output, and uploaded to Pages; they are not committed. The
deployed site is [intelligent-image-restoration.pages.dev](https://intelligent-image-restoration.pages.dev/).

| File             |            Size | SHA-256                                                            |
| ---------------- | --------------: | ------------------------------------------------------------------ |
| `opencv.js`      |   136,516 bytes | `15dd394635e9ddedb67f7d74764c285eec9c7eb541c3b3c7b3025333fae87c23` |
| `opencv_js.wasm` | 3,346,747 bytes | `44d549ebf8291648a28add9f6eb8d7fc5b69c0eb933777335c0f06eb6cfa2191` |

These are the hashes emitted by `build-info.txt` and verified against the
artifact from that run. Each file is below Cloudflare Pages' 25 MiB per-file
limit. Hashes identify a specific build artifact; the earlier table above
records a different successful run.

## Bounded failure investigation

| Attempt             | Hypothesis and change                                                                                                                                                                                                                          | Result and evidence                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — run 49344814490 | The new grayscale NLM output-change assertion exposed that the diagnostic call at `h=6` left the deterministic grayscale fixture unchanged. The output was valid and retained its dimensions, so this was not a build or binding-load failure. | The worker step failed specifically on `data-grayscale-nlm-changed=false`; CLAHE, colored NLM, and validity checks passed. [Failed run](https://github.com/Monish2006-19/Image-Restoration/actions/runs/49344814490). |
| 2 — verified fix    | Tested whether a stronger NLM `h` value would make the deterministic grayscale fixture produce a changed output. Raised the grayscale **verification probe only** from `h=6` to `h=30`; production denoising parameters were not changed.      | The Chromium worker test passed against the artifact from run 49344814490, then the rebuilt artifact passed the full worker check in run 49347012395. The final Actions run and output timings are recorded above.    |

No fallback was needed: the pinned grayscale NLM binding changes the noisy
fixture and passes the browser-worker checks.

## Rebuild

On Linux or macOS with Python 3, CMake, GNU Make, and the pinned Emscripten
SDK available:

```sh
git clone --depth 1 --branch 4.12.0 https://github.com/opencv/opencv.git vendor/opencv
git clone --depth 1 --branch 3.1.74 https://github.com/emscripten-core/emsdk.git vendor/emsdk
cd vendor/emsdk
./emsdk install 3.1.74
./emsdk activate 3.1.74
source ./emsdk_env.sh
cd ../..
bash scripts/opencv/build.sh
npm run test:e2e:opencv
```

The public-repository workflow uses GitHub-hosted Ubuntu runners; public
repositories' standard runner usage is free. The generated assets are also
uploaded as a one-day Actions artifact for diagnostics, but are not committed.
The Pages workflow now deploys the same verified build output directly; see
[`docs/deployment.md`](./deployment.md) for credentials and free-tier limits.
The workflow currently produces a non-fatal Node.js 20 deprecation annotation
for its pinned `@v4` actions.
