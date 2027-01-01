# Degradation estimates

The detectors are deterministic, hand-engineered heuristics that operate on
RGBA pixel data at analysis resolution. They are not AI models. Their scores
are relative estimates in the range 0-1, and all thresholds are uncalibrated
until module M10. Explanations use "uncalibrated estimate" and "estimated
severity"; the scores are not probabilities.

The shared luma conversion uses the weighted RGB components
`0.2126*R + 0.7152*G + 0.0722*B`, normalized to 0-1. Alpha is composited over
mid-gray. Spatial energy is averaged per sampled pixel so it does not grow
simply because the analysis buffer has more pixels. The detectors expect
four-channel RGBA data and reject invalid dimensions or undersized buffers.

## Blur

For each interior pixel, the detector computes the four-neighbour Laplacian
`L = left + right + above + below - 4 center` and the centered horizontal and
vertical gradients. It averages gradient energy over the interior and
calculates the variance of the Laplacian. The score is the gradient magnitude
plus Laplacian standard deviation, subtracted from a fixed normalized energy
scale and clamped to 0-1; a small-detail guard avoids treating a nearly
featureless image as blur. Both energies are averaged per interior sample.
For detail energy `d = sqrt(meanGradientEnergy) + sqrt(laplacianVariance)`,
the score is `0` when `d < 0.004`, otherwise `1 - min(d / 0.07, 1)`.

This is a relative sharpness heuristic, not a physical blur measurement. A
shallow-depth-of-field or bokeh image can be intentionally soft and still
score as blur; a naturally low-detail scene can also resemble blur. Noise,
sharpening halos, and rescaling affect both measurements.

## Noise

At each candidate pixel, the detector compares 3x3-averaged left/right and
above/below neighborhoods, and rejects neighborhoods whose 5x5 luma range is
too large. Only locations below the fixed low-gradient cutoff with limited
local range are retained. It computes a high-pass residual by subtracting the
mean of the eight surrounding luma samples from the center, then estimates its
scale as `1.4826 * MAD / sqrt(1.125)`. The score maps the residual estimate
above a small baseline onto a bounded range:
`max(0, (estimatedNoiseSigma - 0.004) / 0.09)`, clamped to 0-1.

Flat-patch selection reduces the contribution of edges and texture, but cannot
reliably separate sensor noise from film grain, fine texture, demosaicing
artifacts, or sharpening. Images without eligible flat patches produce no
noise estimate.

## Brightness

The detector reports mean luma, p5, p50, p95, and fractions at or below luma 5
and at or above luma 250 on an 8-bit scale. It compares p50's position within
the p5-p95 interval with that interval's midpoint, and combines this center
bias with the clipped-shadow/highlight fractions. Mean luma is reported but is
not by itself a detection signal, so a dark image with a centered, healthy
dynamic range is not flagged merely for being dark.
For robust range above 1 luma unit,
`centerBias = 2 * abs((p50 - p5) / (p95 - p5) - 0.5)`; otherwise it is zero.
The clipping term is `min(1, 2 * (shadowFraction + highlightFraction))`, and
the score is the larger of that term and center bias.

The same pixel distribution can arise from intentional lighting or exposure
mistakes; these statistics cannot infer scene intent. A naturally asymmetric
histogram may still look like an exposure shift.

## Contrast

The detector reports the luma standard deviation, p2-p98 range, and Shannon
entropy of a 256-bin histogram. Its score is the weighted deficit from
normalized measures of those three statistics:

`1 - (0.45 * min(stddev / 110, 1) + 0.35 * min(range / 230, 1) + 0.2 * min(entropy / 7, 1))`

with luma statistics expressed on the 0-255 scale and entropy in bits. A
naturally low-contrast scene can be estimated as degraded; histograms do not
identify the intended look or subject.

## Pixelation

For every candidate block size from 2 through 32 pixels, the detector compares
mean absolute luma gradients on grid-aligned boundaries with gradients away
from those boundaries. For the strongest candidate, it maps positive excess
grid energy `e = max(grid - offGrid, 0)` to a score `e / (e + 0.04)`.

Regular architecture, checkerboards, text, and sensor patterns can align with
the scanned grid and resemble pixelation. Resampling and the selected analysis
resolution can also shift block boundaries or weaken them.

## JPEG compression

Only JPEG sources are evaluated. The detector compares mean absolute luma
gradients at 8x8 block boundaries (`G8`) with gradients inside blocks
(`Ginterior`). Boundary discontinuity is
`max(0, (G8 - Ginterior) / (G8 + Ginterior))`; the ringing indicator averages
opposing gradients within three pixels of strong edges. The score weights the
boundary discontinuity at 0.75 and ringing at 0.25. For any source that
was never JPEG, the result says the detector is not meaningful and reports no
inferred compression degradation.

This does not prove that visible artifacts came from JPEG encoding. Repeated
encoding, rescaling, denoising, content aligned to 8-pixel boundaries, and
sharp natural edges can change these measures. Quality settings are not
recoverable from the pixel data.

## Calibration status

All thresholds are provisional and `calibrated: false`. Synthetic monotonic
sweeps check that scores respond in the expected direction; they do not
establish real-world accuracy, perceptual thresholds, or calibrated severity.
Review thresholds, representative images, and failure cases in module M10
before presenting stronger claims or changing the calibration flag.

## Restoration routing

The pure-TypeScript router uses the detector's `detected` flag and estimated
severity together. Conservative and balanced modes require at least medium
estimated severity; strong mode accepts low estimated severity and always warns
that details may be invented or altered. Conservative mode caps requested
strength at 40%; other modes honor the requested value up to 100%. A zero
strength produces no processing step.

The plan order is fixed: gamma, denoise, CLAHE, deblur or unsharp mask, then
super-resolution. Gamma precedes local contrast enhancement; denoising precedes
sharpening so residual noise is not amplified; enlargement is last so earlier
operations work at source resolution. Compression estimates select mild
bilateral denoising, skip CLAHE when it could emphasize artifacts, and suppress
sharpening. High estimated noise without an applied denoising step also
suppresses sharpening.

Brightness estimates cannot reveal whether a dark image is intentionally
low-key. The router therefore never brightens automatically: it only schedules
the current gamma operation when highlight clipping exceeds shadow clipping,
and otherwise explains why correction was withheld. CLAHE is scheduled only
when the contrast detector fires at the mode's severity threshold.

The AI cost gate uses the runtime-provided estimated cost per megapixel,
multiplied by image megapixels, and compares it with a caller-provided maximum
estimated cost in the same units. It selects AI denoising only when the model
is available, WebAssembly is supported, and the estimate is within budget;
otherwise it selects bilateral denoising and records the reason. These costs
are validated finite, non-negative routing inputs, not benchmark claims.
Super-resolution is considered only when pixelation is estimated and the
corresponding AI path passes the same availability and budget checks.

The current restoration worker has no registered local AI model providers:
availability is false and cost estimates are `null`, so the worker uses
classical denoising and skips unavailable deblur and super-resolution. Do not
replace those unknown costs with guessed values. A future local model provider
must supply its own availability and cost estimate before its execution handler
can be registered.
