#!/usr/bin/env python3
"""
Verifies Churchly's immutable read-only reference SQLite database, manifest checksum,
content counts, FTS5 search indexes, and all 22 packaged hymn audio files.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_REF_DB = ROOT / "data" / "reference" / "churchly_reference.db"
DEFAULT_MANIFEST = ROOT / "data" / "reference" / "churchly_reference.manifest.json"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify() -> dict[str, object]:
    errors: list[str] = []
    if not DEFAULT_REF_DB.is_file():
        return {"verified": False, "errors": [f"Missing reference DB: {DEFAULT_REF_DB}"]}
    if not DEFAULT_MANIFEST.is_file():
        return {"verified": False, "errors": [f"Missing manifest: {DEFAULT_MANIFEST}"]}

    manifest = json.loads(DEFAULT_MANIFEST.read_text(encoding="utf-8"))
    actual_size = DEFAULT_REF_DB.stat().st_size
    actual_sha = sha256_file(DEFAULT_REF_DB)

    if actual_size != manifest.get("reference_db_bytes"):
        errors.append(
            f"Size mismatch: actual={actual_size}, manifest={manifest.get('reference_db_bytes')}"
        )
    if actual_sha != manifest.get("reference_db_sha256"):
        errors.append(
            f"SHA-256 mismatch: actual={actual_sha}, manifest={manifest.get('reference_db_sha256')}"
        )

    for ext in ("-wal", "-shm", "-journal"):
        sidecar = Path(f"{DEFAULT_REF_DB}{ext}")
        if sidecar.exists():
            errors.append(f"Unexpected SQLite sidecar on immutable reference DB: {sidecar}")

    conn = sqlite3.connect(f"file:{DEFAULT_REF_DB}?mode=ro&immutable=1", uri=True)
    counts: dict[str, int] = {}
    try:
        jmode = conn.execute("PRAGMA journal_mode").fetchone()[0]
        if jmode.lower() != "delete":
            errors.append(f"Expected journal_mode=delete, got {jmode}")

        ic = conn.execute("PRAGMA integrity_check").fetchall()
        if ic != [("ok",)]:
            errors.append(f"integrity_check failed: {ic}")

        fks = conn.execute("PRAGMA foreign_key_check").fetchall()
        if fks:
            errors.append(f"foreign_key_check failed: {len(fks)} violations")

        def cnt(sql: str) -> int:
            return int(conn.execute(sql).fetchone()[0])

        counts = {
            "translations": cnt("SELECT COUNT(*) FROM translations"),
            "books": cnt("SELECT COUNT(*) FROM books"),
            "ot_books": cnt("SELECT COUNT(*) FROM books WHERE testament='OT'"),
            "nt_books": cnt("SELECT COUNT(*) FROM books WHERE testament='NT'"),
            "verses": cnt("SELECT COUNT(*) FROM verses"),
            "svd_verses": cnt("SELECT COUNT(*) FROM verses WHERE translation_code='SVD'"),
            "web_verses": cnt("SELECT COUNT(*) FROM verses WHERE translation_code='WEB'"),
            "verses_fts": cnt("SELECT COUNT(*) FROM verses_fts"),
            "hymns": cnt("SELECT COUNT(*) FROM hymns"),
            "hymn_slides": cnt("SELECT COUNT(*) FROM hymn_slides"),
            "hymns_fts": cnt("SELECT COUNT(*) FROM hymns_fts"),
            "hymn_audio_tracks": cnt("SELECT COUNT(*) FROM hymn_audio_tracks"),
            "hymn_melody_profiles": cnt("SELECT COUNT(*) FROM hymn_melody_profiles"),
            "hymn_audio_fingerprints": cnt("SELECT COUNT(*) FROM hymn_audio_fingerprints"),
        }
        for optional_tbl in (
            "bible_interpretation_methods",
            "bible_theological_traditions",
            "bible_research_entries",
            "bible_reading_plans",
            "bible_reading_plan_entries",
        ):
            exists = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (optional_tbl,)
            ).fetchone()
            if exists:
                counts[optional_tbl] = cnt(f'SELECT COUNT(*) FROM "{optional_tbl}"')

        if counts["books"] != 66 or counts["ot_books"] != 39 or counts["nt_books"] != 27:
            errors.append(f"Invalid book counts: {counts['books']} (OT={counts['ot_books']}, NT={counts['nt_books']})")
        if counts["verses"] != 62202 or counts["svd_verses"] != 31104 or counts["web_verses"] != 31098:
            errors.append(f"Invalid verse counts: {counts['verses']} (SVD={counts['svd_verses']}, WEB={counts['web_verses']})")
        if counts["verses_fts"] != 62202:
            errors.append(f"Invalid verses_fts count: {counts['verses_fts']}")
        if counts["hymns"] < 22 or counts["hymn_slides"] < 65 or counts["hymns_fts"] < 22:
            errors.append(f"Invalid hymn counts: hymns={counts['hymns']}, slides={counts['hymn_slides']}, fts={counts['hymns_fts']}")
        if manifest.get("audio_required", True) and counts["hymn_audio_tracks"] < 22:
            errors.append(f"Invalid hymn_audio_tracks count: {counts['hymn_audio_tracks']}")

        # Smoke test FTS5 searches in read-only mode
        fts_en = cnt(
            "SELECT COUNT(*) FROM verses_fts f JOIN verses v ON v.id = f.rowid "
            "WHERE verses_fts MATCH '\"love\"*' AND v.translation_code='WEB'"
        )
        fts_ar = cnt(
            "SELECT COUNT(*) FROM verses_fts f JOIN verses v ON v.id = f.rowid "
            "WHERE verses_fts MATCH '\"محب\"*' AND v.translation_code='SVD'"
        )
        fts_hymn = cnt("SELECT COUNT(*) FROM hymns_fts WHERE hymns_fts MATCH '\"رب\"* OR \"lord\"*'")
        if fts_en == 0 or fts_ar == 0:
            errors.append(f"FTS5 Bible search failed: en={fts_en}, ar={fts_ar}")
        if fts_hymn == 0:
            errors.append("FTS5 Hymn search returned 0 results")
    finally:
        conn.close()

    audio_entries = manifest.get("audio_files", [])
    audio_verified = 0
    for entry in audio_entries:
        rel = entry.get("relative_path", "")
        full = ROOT / rel
        if not full.is_file():
            errors.append(f"Missing audio file: {rel}")
            continue
        if full.stat().st_size != entry.get("size_bytes"):
            errors.append(f"Audio size mismatch: {rel}")
            continue
        if sha256_file(full) != entry.get("sha256"):
            errors.append(f"Audio SHA-256 mismatch: {rel}")
            continue
        audio_verified += 1

    if manifest.get("audio_required", True) and audio_verified < 22:
        errors.append(f"Expected at least 22 verified audio files, got {audio_verified}")

    return {
        "verified": len(errors) == 0,
        "reference_db_path": str(DEFAULT_REF_DB),
        "sha256": actual_sha,
        "bytes": actual_size,
        "counts": counts,
        "audio_files_verified": audio_verified,
        "fts_smoke": {"web_love": fts_en, "svd_mahaba": fts_ar, "hymns": fts_hymn} if "fts_en" in locals() else None,
        "errors": errors,
    }


def main() -> int:
    result = verify()
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result["verified"] else 1


if __name__ == "__main__":
    sys.exit(main())
