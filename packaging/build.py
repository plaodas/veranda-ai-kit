"""Build an unsigned, host-specific desktop package with its license inventory."""

import hashlib
import json
import shutil
import sys
from importlib.metadata import distributions, version
from pathlib import Path

import PyInstaller.__main__


def main():
    root = Path(__file__).resolve().parents[1]
    licenses = root / "build" / "third-party"
    licenses.mkdir(parents=True, exist_ok=True)
    inventory = {}
    for info in distributions():
        name = info.metadata["Name"]
        notices = []
        for relative in info.files or ():
            lower = relative.as_posix().lower()
            if not any(part in lower for part in ("/licenses/", "/license", "/notice", "/copying")):
                continue
            source = info.locate_file(relative)
            if source.is_file() and not relative.is_absolute() and ".." not in relative.parts:
                target = licenses / name / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
                notices.append(relative.as_posix())
        inventory[name] = {"version": info.version, "notices": sorted(notices)}
    app = root / "veranda_kit"
    source_hashes = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(app.glob("*.py"))}
    manifest = licenses / "build.json"
    manifest.write_text(json.dumps({"dependencies": inventory, "source_sha256": source_hashes,
                                    "pyinstaller": version("pyinstaller"), "python": sys.version},
                                   indent=2, sort_keys=True), encoding="utf-8")
    PyInstaller.__main__.run([
        "--noconfirm", "--onedir", "--windowed", "--name", "Veranda AI",
        "--paths", str(root), "--workpath", str(root / "build" / "pyinstaller"),
        "--specpath", str(root / "build"), "--distpath", str(root / "dist"),
        "--add-data", f"{app / 'static'}:veranda_kit/static",
        "--add-data", f"{app / 'starter.txt'}:veranda_kit",
        "--add-data", f"{licenses}:licenses",
        "--add-data", f"{manifest}:veranda_kit",
        "--add-data", f"{root / 'LICENSE'}:licenses",
        "--add-data", f"{root / 'THIRD_PARTY_NOTICES.md'}:licenses",
        str(root / "packaging" / "launch.py"),
    ])


if __name__ == "__main__":
    main()
