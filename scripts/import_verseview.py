#!/usr/bin/env python3
"""
CLI Importer for VerseVIEW / Tasbeehna Hymn Databases into Church AI Presenter.
Supports SQLite (.db, .sqlite, .vvsong), XML (.xml, .vvxml), JSON, CSV, TXT, and ZIP archives.
Does NOT overwrite Bible tables or delete existing hymns; detects duplicates and preserves variants.
"""

import argparse
import csv
import hashlib
import io
import json
import re
import sqlite3
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
TARGET_DB = ROOT_DIR / "data" / "database" / "church_presenter.db"

ARABIC_RE = re.compile(r"[\u0600-\u06FF]")
DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")


def normalize_arabic(text: str) -> str:
    text = DIACRITICS_RE.sub("", text or "")
    text = re.sub(r"[أإآٱ]", "ا", text)
    text = text.replace("ة", "ه").replace("ى", "ي")
    return re.sub(r"\s+", " ", text).strip().lower()


def compute_hash(text: str) -> str:
    return hashlib.sha256(normalize_arabic(text).encode("utf-8")).hexdigest()[:24]


def clean_markup(raw: str) -> str:
    s = (raw or "").replace("\r\n", "\n")
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.IGNORECASE)
    s = re.sub(r"</p>\s*<p[^>]*>", "\n\n", s, flags=re.IGNORECASE)
    s = re.sub(r"</?(p|div|font|b|i|u|span)[^>]*>", "", s, flags=re.IGNORECASE)
    return s.strip()


def split_slides(primary_raw: str, secondary_raw: str = "", is_arabic: bool = True):
    if re.search(r"<slide\b", primary_raw, re.IGNORECASE):
        blocks = [clean_markup(x) for x in re.split(r"<slide\b[^>]*>|</slide>", primary_raw, flags=re.IGNORECASE)]
        blocks = [b for b in blocks if b]
    else:
        blocks = [b.strip() for b in re.split(r"\n\s*\n|\s*\|\|\s*", clean_markup(primary_raw)) if b.strip()]

    sec_blocks = []
    if secondary_raw.strip():
        sec_blocks = [b.strip() for b in re.split(r"\n\s*\n|\s*\|\|\s*", clean_markup(secondary_raw)) if b.strip()]

    slides = []
    verse_num = 0
    for idx, block in enumerate(blocks):
        lines = block.split("\n")
        first = lines[0].strip()
        section_type = "verse"
        label = ""
        if re.match(r"^\[(chorus|c|قرار|القرار)\]$", first, re.IGNORECASE) or re.match(r"^(chorus|قرار|القرار)\s*[:\-]?$", first, re.IGNORECASE):
            section_type = "chorus"
            label = "القرار" if is_arabic else "Chorus"
            lines = lines[1:]
        elif re.match(r"^\[(.+)\]$", first):
            label = first.strip("[]").strip()
            if re.search(r"chorus|قرار", label, re.IGNORECASE):
                section_type = "chorus"
            lines = lines[1:]
        else:
            verse_num += 1
            label = f"العدد {verse_num}" if is_arabic else f"Verse {verse_num}"

        body = "\n".join(lines).strip() or block.strip()
        sec = sec_blocks[idx] if idx < len(sec_blocks) else ""
        slides.append((section_type, label, body, sec))
    return slides


def ensure_schema(conn: sqlite3.Connection) -> None:
    cols = {row[1] for row in conn.execute("PRAGMA table_info(hymns)").fetchall()}
    additions = [
        ("title_ar", "TEXT NOT NULL DEFAULT ''"),
        ("title_en", "TEXT NOT NULL DEFAULT ''"),
        ("title_cop", "TEXT NOT NULL DEFAULT ''"),
        ("lyrics_ar", "TEXT NOT NULL DEFAULT ''"),
        ("lyrics_en", "TEXT NOT NULL DEFAULT ''"),
        ("lyrics_cop", "TEXT NOT NULL DEFAULT ''"),
        ("transliteration", "TEXT NOT NULL DEFAULT ''"),
        ("copyright_info", "TEXT NOT NULL DEFAULT ''"),
        ("content_hash", "TEXT NOT NULL DEFAULT ''"),
        ("duplicate_of_id", "INTEGER"),
        ("use_count", "INTEGER NOT NULL DEFAULT 0"),
        ("last_used_at", "TEXT"),
    ]
    for col, definition in additions:
        if col not in cols:
            conn.execute(f"ALTER TABLE hymns ADD COLUMN {col} {definition}")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS hymn_import_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          filename TEXT NOT NULL,
          format TEXT NOT NULL,
          total_parsed INTEGER NOT NULL DEFAULT 0,
          imported_count INTEGER NOT NULL DEFAULT 0,
          variants_count INTEGER NOT NULL DEFAULT 0,
          duplicate_skipped_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          report_json TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
        """
    )


def parse_file(path: Path):
    ext = path.suffix.lower()
    candidates = []
    errors = []

    if ext == ".zip":
        with zipfile.ZipFile(path, "r") as zf:
            for name in zf.namelist():
                if name.endswith("/") or Path(name).name.startswith("."):
                    continue
                inner_ext = Path(name).suffix.lower()
                if inner_ext in {".db", ".sqlite", ".sqlite3", ".vvsong", ".xml", ".vvxml", ".json", ".csv", ".txt"}:
                    tmp = ROOT_DIR / "data" / f".tmp_{Path(name).name}"
                    tmp.write_bytes(zf.read(name))
                    try:
                        sub_c, sub_e, _ = parse_file(tmp)
                        candidates.extend(sub_c)
                        errors.extend(sub_e)
                    finally:
                        tmp.unlink(missing_ok=True)
        return candidates, errors, "zip"

    if ext in {".db", ".sqlite", ".sqlite3", ".vvsong"}:
        src = sqlite3.connect(str(path))
        src.row_factory = sqlite3.Row
        tables = [r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
        table = next((t for t in tables if re.match(r"^(songs|song|hymns|lyrics)$", t, re.I)), None)
        if not table:
            table = next((t for t in tables if re.search(r"song|hymn|lyric", t, re.I)), None)
        if not table:
            src.close()
            errors.append({"recordIndex": 0, "title": path.name, "reason": "No songs table found"})
            return candidates, errors, "sqlite"
        for idx, row in enumerate(src.execute(f'SELECT * FROM "{table}"').fetchall(), 1):
            d = {k.lower(): row[k] for k in row.keys()}
            title = str(d.get("name") or d.get("title") or d.get("title_ar") or "").strip()
            lyrics = str(d.get("lyrics") or d.get("lyrics_ar") or d.get("text") or "").strip()
            lyrics2 = str(d.get("lyrics2") or d.get("lyrics_en") or d.get("transliteration") or "").strip()
            if not title or not lyrics:
                errors.append({"recordIndex": idx, "title": title or f"#{idx}", "reason": "Missing title or lyrics"})
                continue
            is_ar = bool(ARABIC_RE.search(title + lyrics))
            candidates.append({
                "recordIndex": idx,
                "title": title,
                "title_ar": title if is_ar else "",
                "title_en": str(d.get("name2") or d.get("title2") or d.get("title_en") or ("" if is_ar else title)).strip(),
                "lyrics_ar": clean_markup(lyrics) if is_ar else "",
                "lyrics_en": clean_markup(lyrics) if not is_ar else "",
                "transliteration": clean_markup(lyrics2) if is_ar and lyrics2 and not ARABIC_RE.search(lyrics2) else "",
                "language": "ar" if is_ar else "en",
                "category": str(d.get("category") or "VerseVIEW Import").strip(),
                "author": str(d.get("author") or "Tasbeehna / VerseVIEW Contributors").strip(),
                "source": f"VerseVIEW SQLite ({path.name})",
                "copyright_info": str(d.get("copyright") or d.get("copy") or "").strip(),
                "slides": split_slides(lyrics, lyrics2, is_ar),
            })
        src.close()
        return candidates, errors, "sqlite"

    raw_text = path.read_text(encoding="utf-8-sig")
    if ext in {".xml", ".vvxml"}:
        root = ET.fromstring(raw_text)
        for idx, node in enumerate(root.findall(".//song"), 1):
            title = (node.findtext("name") or node.findtext("title") or "").strip()
            lyrics_el = node.find("lyrics")
            lyrics = ""
            if lyrics_el is not None:
                slide_els = lyrics_el.findall("slide")
                if slide_els:
                    lyrics = "\n\n".join((el.text or "").strip() for el in slide_els if (el.text or "").strip())
                else:
                    lyrics = (lyrics_el.text or "").strip()
            if not title or not lyrics:
                errors.append({"recordIndex": idx, "title": title or f"XML #{idx}", "reason": "Missing title/lyrics"})
                continue
            is_ar = bool(ARABIC_RE.search(title + lyrics))
            candidates.append({
                "recordIndex": idx,
                "title": title,
                "title_ar": title if is_ar else "",
                "title_en": (node.findtext("name2") or node.findtext("title2") or ("" if is_ar else title)).strip(),
                "lyrics_ar": clean_markup(lyrics) if is_ar else "",
                "lyrics_en": clean_markup(lyrics) if not is_ar else "",
                "language": "ar" if is_ar else "en",
                "category": (node.findtext("category") or "VerseVIEW XML").strip(),
                "author": (node.findtext("author") or "Tasbeehna / VerseVIEW Contributors").strip(),
                "source": f"VerseVIEW XML ({path.name})",
                "copyright_info": (node.findtext("copyright") or "").strip(),
                "slides": split_slides(lyrics, "", is_ar),
            })
        return candidates, errors, "xml"

    if ext == ".json":
        data = json.loads(raw_text)
        arr = data if isinstance(data, list) else data.get("songs") or data.get("hymns") or [data]
        for idx, item in enumerate(arr, 1):
            title = str(item.get("title") or item.get("name") or "").strip()
            lyrics = str(item.get("lyrics") or item.get("lyrics_ar") or "").strip()
            if not title or not lyrics:
                errors.append({"recordIndex": idx, "title": title or f"JSON #{idx}", "reason": "Missing title/lyrics"})
                continue
            is_ar = bool(ARABIC_RE.search(title + lyrics))
            candidates.append({
                "recordIndex": idx,
                "title": title,
                "title_ar": title if is_ar else "",
                "title_en": str(item.get("title_en") or ("" if is_ar else title)).strip(),
                "lyrics_ar": clean_markup(lyrics) if is_ar else "",
                "lyrics_en": clean_markup(lyrics) if not is_ar else "",
                "language": item.get("language") or ("ar" if is_ar else "en"),
                "category": str(item.get("category") or "Church Import"),
                "author": str(item.get("author") or "Church Archive"),
                "source": f"JSON Import ({path.name})",
                "copyright_info": str(item.get("copyright_info") or ""),
                "slides": split_slides(lyrics, "", is_ar),
            })
        return candidates, errors, "json"

    if ext == ".csv":
        reader = csv.DictReader(io.StringIO(raw_text))
        for idx, row in enumerate(reader, 1):
            title = (row.get("title") or row.get("name") or "").strip()
            lyrics = (row.get("lyrics") or row.get("text") or "").strip()
            if not title or not lyrics:
                errors.append({"recordIndex": idx, "title": title or f"CSV #{idx}", "reason": "Missing title/lyrics"})
                continue
            is_ar = bool(ARABIC_RE.search(title + lyrics))
            candidates.append({
                "recordIndex": idx,
                "title": title,
                "title_ar": title if is_ar else "",
                "title_en": (row.get("title_en") or ("" if is_ar else title)).strip(),
                "lyrics_ar": clean_markup(lyrics) if is_ar else "",
                "lyrics_en": clean_markup(lyrics) if not is_ar else "",
                "language": row.get("language") or ("ar" if is_ar else "en"),
                "category": row.get("category") or "CSV Import",
                "author": row.get("author") or "Church Archive",
                "source": f"CSV Import ({path.name})",
                "copyright_info": row.get("copyright") or "",
                "slides": split_slides(lyrics, "", is_ar),
            })
        return candidates, errors, "csv"

    # Fallback TXT
    for idx, block in enumerate(re.split(r"\n={3,}\n|\n---HYMN---\n", raw_text), 1):
        if not block.strip():
            continue
        lines = block.strip().split("\n")
        title = re.sub(r"^#\s*|^Title:\s*", "", lines[0], flags=re.I).strip()
        body = "\n".join(lines[1:]).strip() or title
        is_ar = bool(ARABIC_RE.search(block))
        candidates.append({
            "recordIndex": idx,
            "title": title,
            "title_ar": title if is_ar else "",
            "title_en": "" if is_ar else title,
            "lyrics_ar": body if is_ar else "",
            "lyrics_en": "" if is_ar else body,
            "language": "ar" if is_ar else "en",
            "category": "TXT Import",
            "author": "Church Archive",
            "source": f"TXT Import ({path.name})",
            "copyright_info": "",
            "slides": split_slides(body, "", is_ar),
        })
    return candidates, errors, "txt"


def main() -> int:
    parser = argparse.ArgumentParser(description="Import VerseVIEW / Tasbeehna hymns into Church AI Presenter SQLite DB")
    parser.add_argument("input_file", help="Path to .db, .sqlite, .xml, .json, .csv, .txt, or .zip file")
    parser.add_argument("--keep-exact-duplicates", action="store_true", help="Do not skip identical lyric hashes")
    args = parser.parse_args()

    src_path = Path(args.input_file).resolve()
    if not src_path.exists():
        print(json.dumps({"error": f"File not found: {src_path}"}, ensure_ascii=False))
        return 1

    candidates, errors, fmt = parse_file(src_path)
    conn = sqlite3.connect(str(TARGET_DB))
    conn.execute("PRAGMA foreign_keys = ON")
    ensure_schema(conn)

    existing = conn.execute("SELECT id, title_normalized, content_hash FROM hymns").fetchall()
    by_hash = {r[2]: r[0] for r in existing if r[2]}
    by_title = {r[1]: r[0] for r in existing if r[1]}

    imported_ids = []
    variants = []
    duplicates = []

    for c in candidates:
        joined = "\n\n".join(s[2] for s in c["slides"])
        h = compute_hash(joined)
        t_norm = normalize_arabic(c["title"])
        if h in by_hash and not args.keep_exact_duplicates:
            duplicates.append({"recordIndex": c["recordIndex"], "title": c["title"], "reason": f"Duplicate of #{by_hash[h]}"})
            continue
        dup_id = by_title.get(t_norm)
        if dup_id:
            variants.append({"recordIndex": c["recordIndex"], "title": c["title"], "reason": f"Variant of #{dup_id}"})

        cur = conn.execute(
            """
            INSERT INTO hymns (
              title, title_normalized, title_ar, title_en, lyrics_ar, lyrics_en,
              transliteration, language, category, keywords, author, source, license, copyright_info, content_hash, duplicate_of_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                c["title"],
                t_norm,
                c.get("title_ar", ""),
                c.get("title_en", ""),
                c.get("lyrics_ar", ""),
                c.get("lyrics_en", ""),
                c.get("transliteration", ""),
                c["language"],
                c["category"],
                t_norm,
                c["author"],
                c["source"],
                c.get("copyright_info") or "Imported from VerseVIEW",
                c.get("copyright_info", ""),
                h,
                dup_id,
            ),
        )
        new_id = cur.lastrowid
        imported_ids.append(new_id)
        by_hash[h] = new_id
        by_title.setdefault(t_norm, new_id)

        for s_idx, (sec_type, label, body, sec_text) in enumerate(c["slides"], 1):
            conn.execute(
                "INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary, text_secondary) VALUES (?, ?, ?, ?, ?, ?)",
                (new_id, s_idx, sec_type, label, body, sec_text),
            )

    conn.commit()
    conn.close()

    report = {
        "filename": src_path.name,
        "format": fmt,
        "totalParsed": len(candidates) + len(errors),
        "importedCount": len(imported_ids),
        "variantsPreservedCount": len(variants),
        "duplicateSkippedCount": len(duplicates),
        "errorCount": len(errors),
        "duplicates": duplicates,
        "variants": variants,
        "errors": errors,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
