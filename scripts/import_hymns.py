#!/usr/bin/env python3
"""
Import public-domain hymns into the Church AI Presenter SQLite database.
Preserves full source, author, license, and attribution metadata.
"""

import json
import os
import re
import sqlite3
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
HYMNS_JSON = ROOT_DIR / "data" / "hymns" / "public_domain_hymns.json"
DB_PATH = Path(os.environ.get("CHURCHLY_DB_PATH") or (ROOT_DIR / "data" / "database" / "church_presenter.db")).resolve()

ARABIC_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED]")


def normalize_text(text: str) -> str:
    s = ARABIC_DIACRITICS_RE.sub("", text or "")
    s = s.replace("ٱ", "ا").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    s = s.replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي")
    s = re.sub(r"\s+", " ", s).strip().lower()
    return s


def main() -> None:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Database not found at {DB_PATH}. Run download_bible.py first.")

    hymns = json.loads(HYMNS_JSON.read_text(encoding="utf-8"))
    conn = sqlite3.connect(str(DB_PATH))
    conn.execute("PRAGMA foreign_keys = ON")

    inserted = 0
    for item in hymns:
        title = item["title"].strip()
        existing = conn.execute("SELECT id FROM hymns WHERE title = ?", (title,)).fetchone()
        if existing:
            continue

        cur = conn.execute(
            """
            INSERT INTO hymns (title, title_normalized, language, category, keywords, author, source, license, attribution)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                normalize_text(title),
                item["language"],
                item.get("category", "Worship"),
                normalize_text(item.get("keywords", "") + " " + title),
                item.get("author", "Traditional / Unknown"),
                item.get("source", "Public Domain Collection"),
                item.get("license", "Public Domain"),
                item.get("attribution", ""),
            ),
        )
        hymn_id = cur.lastrowid
        for idx, slide in enumerate(item.get("slides", []), start=1):
            conn.execute(
                """
                INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary, text_secondary)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    hymn_id,
                    idx,
                    slide.get("section_type", "verse"),
                    slide.get("label", f"Slide {idx}"),
                    slide["text_primary"].strip(),
                    slide.get("text_secondary", "").strip(),
                ),
            )
        inserted += 1

    # Seed default hymn collection if empty
    coll_count = conn.execute("SELECT COUNT(*) FROM hymn_collections").fetchone()[0]
    if coll_count == 0:
        cur = conn.execute(
            "INSERT INTO hymn_collections (name, description) VALUES (?, ?)",
            ("خدمة الأحد الصباحية — Sunday Morning Service", "قائمة ترانيم جاهزة للاجتماع العام"),
        )
        coll_id = cur.lastrowid
        first_hymns = conn.execute("SELECT id FROM hymns LIMIT 4").fetchall()
        for idx, (hid,) in enumerate(first_hymns, start=1):
            conn.execute(
                "INSERT OR IGNORE INTO hymn_collection_items (collection_id, hymn_id, sort_order) VALUES (?, ?, ?)",
                (coll_id, hid, idx),
            )

    has_fts = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='hymns_fts'").fetchone()
    if has_fts:
        conn.execute("INSERT INTO hymns_fts(hymns_fts) VALUES('rebuild')")

    conn.commit()
    total_hymns = conn.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
    conn.close()
    print(f"Hymns imported: {inserted} new (total in DB: {total_hymns})")


if __name__ == "__main__":
    main()
