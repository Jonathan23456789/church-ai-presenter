#!/usr/bin/env python3
"""
Package the complete standalone Church AI Presenter Windows project into
dist-package/church-ai-presenter.zip (excluding node_modules, .git, and temp caches).
"""

import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_ZIP = ROOT_DIR / "dist-package" / "church-ai-presenter.zip"

EXCLUDE_DIRS = {
    "node_modules",
    ".git",
    ".playwright-cli",
    ".aistudio",
    "dist-package",
    "__pycache__",
    ".venv",
    "venv",
}

EXCLUDE_FILES = {".DS_Store"}


def main() -> None:
    OUT_ZIP.parent.mkdir(parents=True, exist_ok=True)
    added = 0
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT_DIR.rglob("*")):
            if path.is_dir():
                continue
            rel = path.relative_to(ROOT_DIR)
            if any(part in EXCLUDE_DIRS for part in rel.parts):
                continue
            if path.name in EXCLUDE_FILES or path.name.endswith((".bak", "-wal", "-shm", "-journal")):
                continue
            # Exclude raw zipped bible archives since church_presenter.db already has all 66 books imported
            if rel.parts[:3] == ("data", "bible", "sources"):
                continue
            zf.write(path, arcname=str(Path("church-ai-presenter") / rel))
            added += 1

    size_mb = OUT_ZIP.stat().st_size / (1024 * 1024)
    print(f"Packaged {added} files into {OUT_ZIP} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
