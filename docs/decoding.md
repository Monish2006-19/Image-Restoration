# Image decoding

The decoding helpers inspect the image signature and a bounded header read
instead of trusting the filename or declared MIME type. Defaults are 15 MiB per
file, 48 megapixels maximum, and a 24-megapixel working-image cap. All three are
configurable through `ImageValidationLimits`.

JPEG, PNG, and WebP dimensions are read from their image headers before full
decode. JPEG EXIF orientation is read from the TIFF orientation tag. Decoding
uses `createImageBitmap` with `imageOrientation: "from-image"` and, above the
working cap, asks the browser to resize during decode. A decode that does not
honor the requested pixel cap is rejected.

## Browser verification

Verified on 2026-12-14 with Playwright's installed Chromium 159.0.8154.6,
Firefox 159.0, and WebKit 27.2. Generated JPEG fixtures with EXIF orientations
1 through 8 were passed through both `decodeImage` and direct
`createImageBitmap({ imageOrientation: "from-image" })` calls in all three
engines. All eight produced the expected displayed pixel arrangement and
dimensions in each tested engine.

Generated 24-megapixel and 30-megapixel PNGs were decoded in Chromium and
WebKit. The 24-megapixel image decoded without downscaling and produced the
analysis copy; the 30-megapixel image was downscaled to no more than 24
megapixels. These memory tests were skipped in Firefox. They passed in the
headless test environment; this does not establish a maximum safe image size
for every device.

### Outstanding verification

The 24-megapixel decode-and-analysis memory check is verified in Chromium and
WebKit only. The corresponding high-resolution tests were skipped in Firefox,
so Firefox memory use at 24 megapixels remains unverified. Revisit this check
at M8 when memory handling is addressed.

Unit tests also cover truncated EXIF, an invalid TIFF offset, a self-referencing
next-IFD pointer, a 60,000-by-60,000 declared PNG rejected before decode, and a
valid PNG header followed by junk rejected as `DECODE_FAILED`. The malformed
EXIF cases return the safe default orientation or the valid orientation without
an out-of-bounds read or hang. These results apply to the tested versions only;
they do not guarantee identical behavior in other browser releases or devices.
