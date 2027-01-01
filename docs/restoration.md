# Restoration operations

All operations accept a `PixelImage` with row-major RGBA8 bytes and return a
new image plus metadata. Inputs are never modified. CLAHE, denoising, and
resizing take an injected `OpenCvAdapter`; all OpenCV calls and `cv.Mat`
ownership stay in `opencvAdapter.ts`, where `withMats` deletes allocated
objects in `finally`.

## Operations and parameter mapping

- **Gamma correction:** `strength` is in `[0, 1]`; `gamma = 1 + strength`.
  A 256-entry lookup table maps the Rec. 709 luma estimate, and the RGB channels
  are scaled together to retain their relative chroma. Alpha is copied.
- **CLAHE:** OpenCV converts RGBA to CIE Lab, applies CLAHE only to the L
  channel, then converts back. `clipLimit` and tile-grid width/height map
  directly to the OpenCV.js `CLAHE` constructor. Alpha is copied unchanged.
- **Denoising:** `strength` is in `[0, 1]`. Gaussian uses kernel size
  `2 * floor(4 * strength) + 1` (minimum 3) and sigma `4 * strength`; median
  uses the same odd kernel mapping; bilateral uses that diameter with
  `sigmaColor = 75 * strength` and `sigmaSpace = 10 * strength`. NLM maps to
  `h = 3 + 12 * strength`, `hColor = 3 + 18 * strength`, and fixed window sizes
  7 and 21. A zero strength returns a copy without invoking OpenCV. NLM reports
  an explicit error if a build does not expose its binding.
- **Unsharp mask:** separable Gaussian filtering is applied to luma. `amount`
  multiplies the luma residual, `threshold` suppresses small residuals, and
  `maxOvershoot` (default 32 levels) bounds each channel's correction to limit
  halos. Alpha is unchanged.
- **Resize:** output fits within the requested width/height bounds while
  preserving aspect ratio. Shrinking uses area interpolation; enlargement uses
  cubic by default or Lanczos when selected.

These classical operations are not AI restoration. They are deterministic
filters and do not claim to recover information that is absent from the source.
Their parameter settings are not calibrated for every image or display.

## Local restoration flow

The home page accepts JPEG, PNG, and WebP files, validates and decodes them in
the browser, then sends a copied RGBA buffer to a dedicated Web Worker for
analysis, routing, and processing. The decoder's defaults limit uploads to
15 MiB and 48 megapixels, and downscale working pixels above 24 megapixels.
These limits protect browser memory; the selected original file is never
modified. The processed image is offered as a separate PNG download.

No local AI model is currently registered. The interface labels this state and
disables AI-only deblurring and super-resolution; denoising uses the available
classical fallback. The page makes no network request with image content.

## Build and verification

See [the OpenCV build record](./opencv-build.md) for the pinned upstream
versions, CI artifact contents, and the actual generated file sizes once the
Actions build succeeds. Unit tests use a tracked fake Mat runtime to verify
output bounds, identity behavior at zero strength, input immutability, and
cleanup on normal and exceptional paths. A dedicated Chromium test verifies
the compiled build in a browser Web Worker.
