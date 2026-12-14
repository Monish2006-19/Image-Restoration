#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
opencv_source="${OPENCV_SOURCE_DIR:-${repo_root}/vendor/opencv}"
build_dir="${OPENCV_BUILD_DIR:-${repo_root}/vendor/opencv-build}"
output_dir="${repo_root}/public/vendor/opencv"

if [[ ! -f "${opencv_source}/platforms/js/build_js.py" ]]; then
  echo "OpenCV source was not found at ${opencv_source}." >&2
  exit 1
fi

if ! command -v emcmake >/dev/null || ! command -v python3 >/dev/null; then
  echo "Activate a pinned Emscripten SDK and install Python 3 before building." >&2
  exit 1
fi

python3 "${repo_root}/scripts/opencv/extend-photo-whitelist.py" \
  "${opencv_source}/modules/photo/misc/js/gen_dict.json"

emcmake python3 "${opencv_source}/platforms/js/build_js.py" "${build_dir}" \
  --build_wasm \
  --disable_single_file \
  --build_flags="-s EXPORT_ES6=1" \
  -DBUILD_LIST=core,imgproc,photo,js \
  -DBUILD_TESTS=OFF \
  -DBUILD_PERF_TESTS=OFF \
  -DBUILD_EXAMPLES=OFF \
  -DBUILD_opencv_apps=OFF \
  -DWITH_OPENCL=OFF

mkdir -p "${output_dir}"
cp "${build_dir}/bin/opencv_js.js" "${output_dir}/opencv.js"
cp "${build_dir}/bin/opencv_js.wasm" "${output_dir}/opencv_js.wasm"
cp "${opencv_source}/LICENSE" "${output_dir}/LICENSE"

python3 - "${output_dir}" <<'PY'
import hashlib
import sys
from pathlib import Path

output = Path(sys.argv[1])
assets = (output / "opencv.js", output / "opencv_js.wasm")
for asset in assets:
    if not asset.is_file() or asset.stat().st_size == 0:
        raise SystemExit(f"Expected non-empty build output: {asset}")

print("OpenCV.js artifacts:")
build_info = ["OpenCV 4.12.0", "Emscripten 3.1.74"]
for asset in assets:
    content = asset.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    print(f"{asset.name}: {len(content)} bytes")
    print(f"{asset.name} sha256: {digest}")
    build_info.extend(
        [
            f"{asset.name}: {len(content)} bytes",
            f"{asset.name} sha256: {digest}",
        ]
    )
total = sum(asset.stat().st_size for asset in assets)
print(f"Total: {total} bytes")
build_info.extend([f"Total: {total} bytes", ""])
(output / "build-info.txt").write_text("\n".join(build_info), encoding="utf-8")
PY
