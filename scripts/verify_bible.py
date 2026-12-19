#!/usr/bin/env python3
"""
Verify Bible database completeness (all 66 books, chapters, verses, and sample texts).
Exits non-zero if any book, chapter, or translation is incomplete.
"""

import json
import os
import sqlite3
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("CHURCHLY_DB_PATH") or (ROOT_DIR / "data" / "database" / "church_presenter.db")).resolve()


def verify(db_path: Path = DB_PATH) -> dict:
    if not db_path.exists():
        raise FileNotFoundError(f"Database not found at {db_path}")

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row

    books_total = conn.execute("SELECT COUNT(*) FROM books").fetchone()[0]
    ot_books = conn.execute("SELECT COUNT(*) FROM books WHERE testament = 'OT'").fetchone()[0]
    nt_books = conn.execute("SELECT COUNT(*) FROM books WHERE testament = 'NT'").fetchone()[0]

    assert books_total == 66, f"Expected 66 books, found {books_total}"
    assert ot_books == 39, f"Expected 39 OT books, found {ot_books}"
    assert nt_books == 27, f"Expected 27 NT books, found {nt_books}"

    translations = {}
    for row in conn.execute("SELECT * FROM translations").fetchall():
        code = row["code"]
        b_cnt = conn.execute(
            "SELECT COUNT(DISTINCT book_id) FROM verses WHERE translation_code = ?", (code,)
        ).fetchone()[0]
        c_cnt = conn.execute(
            "SELECT COUNT(DISTINCT book_code || ':' || chapter) FROM verses WHERE translation_code = ?",
            (code,),
        ).fetchone()[0]
        v_cnt = conn.execute(
            "SELECT COUNT(*) FROM verses WHERE translation_code = ?", (code,)
        ).fetchone()[0]

        assert b_cnt == 66, f"{code}: expected 66 books, found {b_cnt}"
        assert c_cnt == 1189, f"{code}: expected 1189 chapters, found {c_cnt}"
        assert v_cnt >= 31000, f"{code}: expected >=31000 verses, found {v_cnt}"

        # Check every book has >= 1 chapter & verse
        missing = conn.execute(
            """
            SELECT b.code FROM books b
            LEFT JOIN verses v ON v.book_id = b.id AND v.translation_code = ?
            GROUP BY b.id
            HAVING COUNT(v.id) = 0
            """,
            (code,),
        ).fetchall()
        assert len(missing) == 0, f"{code}: missing books {[m['code'] for m in missing]}"

        translations[code] = {
            "books": b_cnt,
            "chapters": c_cnt,
            "verses": v_cnt,
            "license": row["license"],
            "source_name": row["source_name"],
        }

    assert "SVD" in translations, "Missing Arabic SVD translation"
    assert "WEB" in translations, "Missing English WEB translation"

    # Spot check John 3:16 and Genesis 1:1 and Revelation 22:21
    samples = {}
    for code in ("SVD", "WEB"):
        jhn = conn.execute(
            "SELECT text FROM verses WHERE translation_code=? AND book_code='JHN' AND chapter=3 AND verse=16",
            (code,),
        ).fetchone()
        gen = conn.execute(
            "SELECT text FROM verses WHERE translation_code=? AND book_code='GEN' AND chapter=1 AND verse=1",
            (code,),
        ).fetchone()
        rev = conn.execute(
            "SELECT text FROM verses WHERE translation_code=? AND book_code='REV' AND chapter=22 AND verse=21",
            (code,),
        ).fetchone()
        assert jhn and gen and rev, f"{code}: missing spot-check verses"
        samples[code] = {
            "GEN_1_1": gen["text"],
            "JHN_3_16": jhn["text"],
            "REV_22_21": rev["text"],
        }

    hymns_count = conn.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
    conn.close()

    return {
        "verified": True,
        "books_total": books_total,
        "ot_books": ot_books,
        "nt_books": nt_books,
        "translations": translations,
        "hymns_count": hymns_count,
        "samples": samples,
    }


if __name__ == "__main__":
    try:
        report = verify()
        print(json.dumps(report, ensure_ascii=False, indent=2))
    except Exception as exc:
        print(f"VERIFICATION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
