"""Collect the explicit local review archive and stable SHA-256 list."""

from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist/rc.4"
NAME = "Veranda-AI-Kit-1.0.0-rc.4-review"


def main():
    entries = {
        "index.html": DIST / "index.html",
        "START_HERE.md": ROOT / "docs/START_HERE.md",
        **{name: ROOT.parent / name for name in ("LICENSE", "PROVENANCE.md", "THIRD_PARTY_NOTICES.md")},
        **{f"browser/docs/{name}": ROOT / "docs" / name for name in
           ("ACCEPTANCE.md", "ASSET_RIGHTS.md", "FREE_RESEARCH_NOTEBOOK.md", "RELEASE_STATUS.md")},
        "browser/THIRD_PARTY_NOTICES.md": ROOT / "THIRD_PARTY_NOTICES.md",
    }
    notices = ROOT / "notices/rust-1.88.0"
    entries["browser/notices/rust-1.88.0/COPYRIGHT-library.html"] = notices / "COPYRIGHT-library.html"
    for name in ("Apache-2.0", "BSD-2-Clause", "CC-BY-SA-4.0", "GCC-exception-3.1", "GPL-2.0-only",
                 "GPL-3.0-or-later", "ISC", "LLVM-exception", "MIT", "NCSA", "OFL-1.1", "Unicode-3.0"):
        path = notices / "licenses" / (name + ".txt")
        entries["browser/" + path.relative_to(ROOT).as_posix()] = path
    payloads = {name: path.read_bytes() for name, path in sorted(entries.items())}
    hashes = "".join(f"{sha256(data).hexdigest()}  {name}\n" for name, data in payloads.items())
    archive_path = DIST / (NAME + ".zip")
    with ZipFile(archive_path, "w") as archive:
        for name, data in {**payloads, "SHA256SUMS.txt": hashes.encode()}.items():
            info = ZipInfo(name, date_time=(2026, 11, 30, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    archive_hash = sha256(archive_path.read_bytes()).hexdigest()
    archive_entry = f"{archive_hash}  {archive_path.name}\n"
    (DIST / "SHA256SUMS.txt").write_bytes((hashes + archive_entry).encode("utf-8"))
    archive_path.with_suffix(".zip.sha256").write_bytes(archive_entry.encode("utf-8"))
    print(archive_path, archive_hash)


if __name__ == "__main__":
    main()
