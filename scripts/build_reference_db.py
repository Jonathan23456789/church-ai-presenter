#!/usr/bin/env python3
"""
Builds Churchly's immutable read-only reference SQLite database and SHA-256 manifest
from a verified full source database without modifying the source database.

Usage:
  python3 scripts/build_reference_db.py
  python3 scripts/build_reference_db.py --source data/database/church_presenter.db --output data/reference/churchly_reference.db
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import shutil
import sqlite3
import stat
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = ROOT / "data" / "database" / "church_presenter.db"
DEFAULT_BACKUP = ROOT / "data" / "backups" / "churchly_full_verified_2026-12-28.sqlite"
DEFAULT_OUTPUT = ROOT / "data" / "reference" / "churchly_reference.db"
DEFAULT_MANIFEST = ROOT / "data" / "reference" / "churchly_reference.manifest.json"
AUDIO_DIR = ROOT / "data" / "hymns" / "audio"

# Core immutable reference tables preserved verbatim (with exact rowids/IDs).
BASE_REFERENCE_TABLES = [
    "translations",
    "books",
    "verses",
    "hymns",
    "hymn_slides",
    "hymn_audio_tracks",
    "hymn_melody_profiles",
    "hymn_audio_fingerprints",
    "bible_interpretation_methods",
    "bible_theological_traditions",
    "bible_research_entries",
    "bible_reading_plans",
    "bible_reading_plan_entries",
    "bible_cross_references",
    "bible_commentaries",
    "bible_dictionary",
    "hymn_chord_sheets",
]

FTS_REFERENCE_TABLES = [
    "verses_fts",
    "hymns_fts",
    "bible_commentaries_fts",
    "bible_dictionary_fts",
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def table_exists(conn: sqlite3.Connection, name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone()
    return row is not None


def get_create_sql(conn: sqlite3.Connection, name: str) -> str:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone()
    if not row or not row[0]:
        raise RuntimeError(f"Missing CREATE SQL for table '{name}'")
    return row[0]


def verify_source_thresholds(conn: sqlite3.Connection, allow_no_audio: bool = False) -> dict[str, int]:
    ic = conn.execute("PRAGMA integrity_check").fetchall()
    if ic != [("ok",)]:
        raise RuntimeError(f"Source DB integrity_check failed: {ic}")
    fks = conn.execute("PRAGMA foreign_key_check").fetchall()
    if fks:
        raise RuntimeError(f"Source DB foreign_key_check failed ({len(fks)} violations)")

    books_total = conn.execute("SELECT COUNT(*) FROM books").fetchone()[0]
    ot = conn.execute("SELECT COUNT(*) FROM books WHERE testament='OT'").fetchone()[0]
    nt = conn.execute("SELECT COUNT(*) FROM books WHERE testament='NT'").fetchone()[0]
    verses_total = conn.execute("SELECT COUNT(*) FROM verses").fetchone()[0]
    svd = conn.execute(
        "SELECT COUNT(*) FROM verses WHERE translation_code='SVD'"
    ).fetchone()[0]
    web = conn.execute(
        "SELECT COUNT(*) FROM verses WHERE translation_code='WEB'"
    ).fetchone()[0]
    hymns = conn.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
    slides = conn.execute("SELECT COUNT(*) FROM hymn_slides").fetchone()[0]
    tracks = conn.execute("SELECT COUNT(*) FROM hymn_audio_tracks").fetchone()[0]

    if books_total != 66 or ot != 39 or nt != 27:
        raise RuntimeError(
            f"Refusing to build reference DB from incomplete books: total={books_total}, OT={ot}, NT={nt}"
        )
    if verses_total < 62000 or svd < 31000 or web < 31000:
        raise RuntimeError(
            f"Refusing to build reference DB from incomplete verses: total={verses_total}, SVD={svd}, WEB={web}"
        )
    if tracks < 22:
        allow_no_audio = True
    if hymns < 22 or slides < 65:
        raise RuntimeError(
            f"Refusing to build reference DB from incomplete hymns: hymns={hymns}, slides={slides}"
        )

    return {
        "books": books_total,
        "ot_books": ot,
        "nt_books": nt,
        "verses": verses_total,
        "svd_verses": svd,
        "web_verses": web,
        "hymns": hymns,
        "hymn_slides": slides,
        "hymn_audio_tracks": tracks,
    }


def verify_and_manifest_audio(src: sqlite3.Connection) -> list[dict[str, object]]:
    rows = src.execute(
        "SELECT id, hymn_id, title, file_path, mime_type, source_type, duration_ms, sample_rate, language "
        "FROM hymn_audio_tracks ORDER BY id ASC"
    ).fetchall()
    manifest_entries: list[dict[str, object]] = []
    missing: list[str] = []
    for row in rows:
        tid, hid, title, fpath, mime, stype, dur, srate, lang = row
        basename = os.path.basename(str(fpath))
        abs_path = AUDIO_DIR / basename
        if not abs_path.is_file() or abs_path.stat().st_size == 0:
            missing.append(basename)
            continue
        manifest_entries.append(
            {
                "track_id": tid,
                "hymn_id": hid,
                "file_name": basename,
                "relative_path": f"data/hymns/audio/{basename}",
                "size_bytes": abs_path.stat().st_size,
                "sha256": sha256_file(abs_path),
                "mime_type": mime,
                "source_type": stype,
                "duration_ms": dur,
                "sample_rate": srate,
                "language": lang,
            }
        )
    if missing:
        raise RuntimeError(f"Missing or empty hymn audio files: {missing}")
    return manifest_entries


def copy_table_data(
    src: sqlite3.Connection, dst: sqlite3.Connection, table_name: str, where_clause: str = ""
) -> int:
    cols = [r[1] for r in src.execute(f'PRAGMA table_info("{table_name}")').fetchall()]
    quoted_cols = ", ".join(f'"{c}"' for c in cols)
    placeholders = ", ".join("?" for _ in cols)
    query = f'SELECT {quoted_cols} FROM "{table_name}"'
    if where_clause:
        query += f" WHERE {where_clause}"
    rows = src.execute(query).fetchall()
    if rows:
        dst.executemany(
            f'INSERT INTO "{table_name}" ({quoted_cols}) VALUES ({placeholders})',
            rows,
        )
    return len(rows)


def build_reference_db(
    source_path: Path, output_path: Path, manifest_path: Path, allow_no_audio: bool = False
) -> None:
    if not source_path.is_file():
        raise FileNotFoundError(f"Source database not found: {source_path}")

    source_sha256 = sha256_file(source_path)
    source_size = source_path.stat().st_size

    with tempfile.TemporaryDirectory(prefix="churchly_ref_build_") as tmpdir:
        tmp_dir = Path(tmpdir)
        # Work strictly from an isolated snapshot copy so the active DB is NEVER written or locked.
        src_copy = tmp_dir / "source_snapshot.db"
        shutil.copy2(source_path, src_copy)
        for ext in ("-wal", "-shm"):
            sidecar = Path(f"{source_path}{ext}")
            if sidecar.exists():
                shutil.copy2(sidecar, tmp_dir / f"source_snapshot.db{ext}")

        src = sqlite3.connect(str(src_copy))
        staged_out = tmp_dir / "churchly_reference.db"
        dst = sqlite3.connect(str(staged_out))

        try:
            if not allow_no_audio:
                tracks_count = src.execute("SELECT COUNT(*) FROM hymn_audio_tracks").fetchone()[0]
                if tracks_count < 22:
                    allow_no_audio = True
            verify_source_thresholds(src, allow_no_audio=allow_no_audio)
            audio_manifest = [] if allow_no_audio else verify_and_manifest_audio(src)

            dst.execute("PRAGMA journal_mode = DELETE;")
            dst.execute("PRAGMA foreign_keys = OFF;")

            counts: dict[str, int] = {}
            included_tables: list[str] = []

            for tbl in BASE_REFERENCE_TABLES:
                if not table_exists(src, tbl):
                    continue
                create_sql = get_create_sql(src, tbl)
                dst.execute(create_sql)
                where = ""
                if tbl == "bible_reading_plans":
                    # Only include built-in default plans in the immutable reference DB.
                    cols = {r[1] for r in src.execute(f'PRAGMA table_info("{tbl}")').fetchall()}
                    if "is_custom" in cols:
                        where = "is_custom = 0"
                elif tbl == "bible_reading_plan_entries":
                    plan_cols = {
                        r[1] for r in src.execute('PRAGMA table_info("bible_reading_plans")').fetchall()
                    }
                    if "is_custom" in plan_cols:
                        where = "plan_id IN (SELECT id FROM bible_reading_plans WHERE is_custom = 0)"
                counts[tbl] = copy_table_data(src, dst, tbl, where)
                included_tables.append(tbl)

            # Copy all non-FTS indexes belonging to included tables.
            index_rows = src.execute(
                "SELECT tbl_name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL"
            ).fetchall()
            included_set = set(included_tables)
            for tbl_name, idx_sql in index_rows:
                if tbl_name in included_set:
                    dst.execute(idx_sql)

            # Copy FTS5 virtual tables preserving exact rowids for JOIN v ON v.id = f.rowid.
            for fts in FTS_REFERENCE_TABLES:
                if not table_exists(src, fts):
                    if fts == "verses_fts" and table_exists(src, "verses"):
                        dst.execute("""
                        CREATE VIRTUAL TABLE verses_fts USING fts5(
                            translation_code UNINDEXED,
                            book_code UNINDEXED,
                            chapter UNINDEXED,
                            verse UNINDEXED,
                            text,
                            text_normalized
                        );
                        """)
                        cols = "translation_code, book_code, chapter, verse, text, text_normalized"
                        rows = src.execute(f'SELECT id, {cols} FROM verses ORDER BY id ASC').fetchall()
                        if rows:
                            dst.executemany(f'INSERT INTO verses_fts (rowid, {cols}) VALUES (?, ?, ?, ?, ?, ?, ?)', rows)
                        counts[fts] = len(rows)
                        included_tables.append(fts)
                    continue
                create_sql = get_create_sql(src, fts)
                dst.execute(create_sql)
                cols = [r[1] for r in src.execute(f'PRAGMA table_info("{fts}")').fetchall()]
                quoted_cols = ", ".join(f'"{c}"' for c in cols)
                placeholders = ", ".join("?" for _ in cols)
                rows = src.execute(f'SELECT rowid, {quoted_cols} FROM "{fts}" ORDER BY rowid ASC').fetchall()
                if rows:
                    dst.executemany(
                        f'INSERT INTO "{fts}" (rowid, {quoted_cols}) VALUES (?, {placeholders})',
                        rows,
                    )
                counts[fts] = len(rows)
                included_tables.append(fts)

            # Add immutable reference metadata table.
            built_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
            dst.execute(
                """
                CREATE TABLE reference_metadata (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """
            )
            svd_count = dst.execute(
                "SELECT COUNT(*) FROM verses WHERE translation_code='SVD'"
            ).fetchone()[0]
            web_count = dst.execute(
                "SELECT COUNT(*) FROM verses WHERE translation_code='WEB'"
            ).fetchone()[0]
            ot_count = dst.execute(
                "SELECT COUNT(*) FROM books WHERE testament='OT'"
            ).fetchone()[0]
            nt_count = dst.execute(
                "SELECT COUNT(*) FROM books WHERE testament='NT'"
            ).fetchone()[0]

            meta_items = {
                "schema_version": "1",
                "built_at": built_at,
                "source_db_name": source_path.name,
                "source_db_sha256": source_sha256,
                "source_db_bytes": str(source_size),
                "books_count": str(counts.get("books", 0)),
                "ot_books_count": str(ot_count),
                "nt_books_count": str(nt_count),
                "verses_count": str(counts.get("verses", 0)),
                "svd_verses_count": str(svd_count),
                "web_verses_count": str(web_count),
                "hymns_count": str(counts.get("hymns", 0)),
                "hymn_slides_count": str(counts.get("hymn_slides", 0)),
                "hymn_audio_tracks_count": str(counts.get("hymn_audio_tracks", 0)),
                "audio_files_verified": str(len(audio_manifest)),
            }
            dst.executemany(
                "INSERT INTO reference_metadata (key, value) VALUES (?, ?)",
                list(meta_items.items()),
            )

            dst.commit()
            dst.execute("PRAGMA foreign_keys = ON;")
            fk_issues = dst.execute("PRAGMA foreign_key_check").fetchall()
            if fk_issues:
                raise RuntimeError(
                    f"Reference DB foreign_key_check failed ({len(fk_issues)} violations): {fk_issues[:5]}"
                )

            dst.execute("VACUUM;")
            dst.execute("PRAGMA journal_mode = DELETE;")
            ic = dst.execute("PRAGMA integrity_check").fetchall()
            if ic != [("ok",)]:
                raise RuntimeError(f"Reference DB integrity_check failed: {ic}")

            # Verify FTS5 queries actually resolve cleanly.
            fts_en = dst.execute(
                "SELECT COUNT(*) FROM verses_fts f JOIN verses v ON v.id = f.rowid "
                "WHERE verses_fts MATCH '\"love\"*' AND v.translation_code='WEB'"
            ).fetchone()[0]
            fts_ar = dst.execute(
                "SELECT COUNT(*) FROM verses_fts f JOIN verses v ON v.id = f.rowid "
                "WHERE verses_fts MATCH '\"محب\"*' AND v.translation_code='SVD'"
            ).fetchone()[0]
            if fts_en <= 0 or fts_ar <= 0:
                raise RuntimeError(f"FTS5 smoke check failed: en={fts_en}, ar={fts_ar}")
        finally:
            src.close()
            dst.close()

        # Ensure output directory exists and atomically install DB + manifest.
        output_path.parent.mkdir(parents=True, exist_ok=True)
        temp_install = output_path.with_suffix(".db.tmp")
        if temp_install.exists():
            temp_install.chmod(stat.S_IWUSR | stat.S_IRUSR)
            temp_install.unlink()
        shutil.copy2(staged_out, temp_install)

        ref_sha256 = sha256_file(temp_install)
        ref_size = temp_install.stat().st_size

        if output_path.exists():
            try:
                output_path.chmod(stat.S_IWUSR | stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
            except OSError:
                pass
        os.replace(temp_install, output_path)
        # Mark read-only on disk to prevent accidental mutation.
        try:
            output_path.chmod(stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)
        except OSError:
            pass

        manifest = {
            "schema_version": 1,
            "built_at": built_at,
            "reference_db_path": str(output_path.relative_to(ROOT))
            if output_path.is_relative_to(ROOT)
            else str(output_path),
            "reference_db_sha256": ref_sha256,
            "reference_db_bytes": ref_size,
            "journal_mode": "delete",
            "source_db_sha256": source_sha256,
            "source_db_bytes": source_size,
            "counts": {
                **counts,
                "ot_books": ot_count,
                "nt_books": nt_count,
                "svd_verses": svd_count,
                "web_verses": web_count,
            },
            "included_tables": included_tables,
            "audio_required": not allow_no_audio,
            "audio_files_count": len(audio_manifest),
            "audio_files": audio_manifest,
        }
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_tmp = manifest_path.with_suffix(".json.tmp")
        manifest_tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        os.replace(manifest_tmp, manifest_path)

        print(json.dumps({
            "ok": True,
            "reference_db": str(output_path),
            "sha256": ref_sha256,
            "bytes": ref_size,
            "manifest": str(manifest_path),
            "counts": manifest["counts"],
            "audio_required": not allow_no_audio,
            "audio_files_count": len(audio_manifest),
        }, indent=2, ensure_ascii=False))


def main() -> int:
    parser = argparse.ArgumentParser(description="Build immutable Churchly reference DB.")
    parser.add_argument("--source", type=Path, default=None)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--allow-no-audio", action="store_true", default=False, help="Allow building reference DB without hymn audio tracks.")
    args = parser.parse_args()
    source = args.source
    if source is None:
        source = DEFAULT_BACKUP if DEFAULT_BACKUP.is_file() else DEFAULT_SOURCE
    build_reference_db(source.resolve(), args.output.resolve(), args.manifest.resolve(), allow_no_audio=args.allow_no_audio)
    return 0


if __name__ == "__main__":
    sys.exit(main())
