# OpenCV.js build

The OpenCV.js build is generated in GitHub Actions; the compiled JavaScript and
WebAssembly files are intentionally not committed. CI pins OpenCV tag `4.12.0`
(released 2025-07-02) and Emscripten SDK `3.1.74` (released 2024-12-14).
Sources: [OpenCV 4.12.0 release](https://github.com/opencv/opencv/releases/tag/4.12.0)
and [Emscripten SDK 3.1.74](https://github.com/emscripten-core/emsdk/tree/3.1.74).

`scripts/opencv/build.sh` uses OpenCV's `platforms/js/build_js.py`, builds the
`core`, `imgproc`, and `photo` modules and their dependencies, and disables
tests, performance tests, and examples. The build helper adds
`fastNlMeansDenoising` and `fastNlMeansDenoisingColored` to the pinned photo
module's JavaScript whitelist. The browser smoke test loads the resulting
assets in a classic Web Worker and executes CLAHE and non-local means on a
generated in-memory image. The probe calls both grayscale and colored NLM
bindings before running the restoration API.

The first successful compile on Actions run
[49327447188](https://github.com/Monish2006-19/Image-Restoration/actions/runs/49327447188)
reported `opencv.js` at **137,399 bytes** and `opencv_js.wasm` at
**3,346,683 bytes**, **3,484,082 bytes total**. The build step passed, but that
run's browser-worker verification failed; these are build-size measurements,
not evidence that the worker probe passed.

The OpenCV license is copied alongside the generated files because the
upstream license requires its copyright notice and disclaimer to accompany
binary distributions. The workflow prints each binary's byte size and total
in its Actions log and does not upload or retain build artifacts. No binary
size is claimed here until a successful Actions build produces it. It runs on
the public repository's standard GitHub-hosted runner, which GitHub currently
lists as free for public repositories; this job is capped at 60 minutes and
only runs when its build or verification sources change. See
[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
for current runner and storage limits.

For local builds, install and activate Emscripten 3.1.74, check out OpenCV
4.12.0 to `vendor/opencv`, then run:

```sh
bash scripts/opencv/build.sh
npm run test:e2e:opencv
```

The local build requires Python 3, CMake, GNU Make, and Emscripten. The current
Windows development host does not provide those build tools, so the first
verified build must come from the pinned GitHub Actions job.
