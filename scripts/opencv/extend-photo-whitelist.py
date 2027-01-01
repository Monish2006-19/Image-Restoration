import json
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: extend-photo-whitelist.py <photo gen_dict.json>")

    path = Path(sys.argv[1])
    whitelist_path = path.resolve()
    config = json.loads(whitelist_path.read_text(encoding="utf-8"))
    methods = config["whitelist"][""]

    required = ("fastNlMeansDenoising", "fastNlMeansDenoisingColored")
    missing = [method for method in required if method not in methods]
    if missing:
        methods.extend(missing)
        whitelist_path.write_text(
            json.dumps(config, indent=4) + "\n",
            encoding="utf-8",
        )

    for method in required:
        if method not in methods:
            raise SystemExit(f"OpenCV photo whitelist is missing {method}.")

    print(f"Verified photo JavaScript bindings: {', '.join(required)}")


if __name__ == "__main__":
    main()
