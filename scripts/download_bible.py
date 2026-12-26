#!/usr/bin/env python3
"""
Download and import complete 66-book Bible datasets (Arabic SVD & English WEB)
into the local SQLite database for Church AI Presenter.

Sources (Public Domain, redistributable):
- Arabic Smith & Van Dyck (SVD): https://ebible.org/Scriptures/arb-vd_vpl.zip
- World English Bible (WEB): https://ebible.org/Scriptures/eng-web_vpl.zip
"""

import os
import re
import sqlite3
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SOURCES_DIR = ROOT_DIR / "data" / "bible" / "sources"
DB_PATH = ROOT_DIR / "data" / "database" / "church_presenter.db"

SVD_URL = "https://ebible.org/Scriptures/arb-vd_vpl.zip"
WEB_URL = "https://ebible.org/Scriptures/eng-web_vpl.zip"

# Canonical 66 Evangelical Protestant books in order
# (id, code, testament, name_ar, name_en, aliases_ar, aliases_en)
CANONICAL_BOOKS = [
    (1, "GEN", "OT", "التكوين", "Genesis", "سفر التكوين|تكوين|تك", "Gen|Ge|Gn"),
    (2, "EXO", "OT", "الخروج", "Exodus", "سفر الخروج|خروج|خر", "Exod|Ex|Exo"),
    (3, "LEV", "OT", "اللاويين", "Leviticus", "سفر اللاويين|لاويين|لا", "Lev|Le|Lv"),
    (4, "NUM", "OT", "العدد", "Numbers", "سفر العدد|عدد|عد", "Num|Nu|Nm|Nb"),
    (5, "DEU", "OT", "التثنية", "Deuteronomy", "سفر التثنية|تثنية|تث", "Deut|Dt|De"),
    (6, "JOS", "OT", "يشوع", "Joshua", "سفر يشوع|يش", "Josh|Jos|Jsh"),
    (7, "JDG", "OT", "القضاة", "Judges", "سفر القضاة|قضاة|قض", "Judg|Jdg|Jg|Jdgs"),
    (8, "RUT", "OT", "راعوث", "Ruth", "سفر راعوث|را", "Rth|Ru"),
    (9, "1SA", "OT", "صموئيل الأول", "1 Samuel", "صموئيل الاول|١ صموئيل|1 صموئيل|صم 1|١صم", "1 Sam|1Sam|1Sa|I Samuel|First Samuel"),
    (10, "2SA", "OT", "صموئيل الثاني", "2 Samuel", "صموئيل التاني|٢ صموئيل|2 صموئيل|صم 2|٢صم", "2 Sam|2Sam|2Sa|II Samuel|Second Samuel"),
    (11, "1KI", "OT", "الملوك الأول", "1 Kings", "ملوك الأول|ملوك اول|١ ملوك|1 ملوك|مل 1", "1 Kgs|1Kgs|1Ki|I Kings|First Kings"),
    (12, "2KI", "OT", "الملوك الثاني", "2 Kings", "ملوك الثاني|ملوك تاني|٢ ملوك|2 ملوك|مل 2", "2 Kgs|2Kgs|2Ki|II Kings|Second Kings"),
    (13, "1CH", "OT", "أخبار الأيام الأول", "1 Chronicles", "اخبار الايام الاول|أخبار أول|١ أخبار|1 اخبار|١اخ", "1 Chr|1Chr|1Ch|I Chronicles"),
    (14, "2CH", "OT", "أخبار الأيام الثاني", "2 Chronicles", "اخبار الايام التاني|أخبار ثاني|٢ أخبار|2 اخبار|٢اخ", "2 Chr|2Chr|2Ch|II Chronicles"),
    (15, "EZR", "OT", "عزرا", "Ezra", "سفر عزرا|عز", "Ezr|Ez"),
    (16, "NEH", "OT", "نحميا", "Nehemiah", "سفر نحميا|نح", "Neh|Ne"),
    (17, "EST", "OT", "أستير", "Esther", "سفر أستير|استير|أس", "Esth|Est|Es"),
    (18, "JOB", "OT", "أيوب", "Job", "سفر أيوب|ايوب|أي", "Jb"),
    (19, "PSA", "OT", "المزامير", "Psalms", "مزمور|مزامير|المزمور|مز", "Psalm|Ps|Psa|Psm|Pss"),
    (20, "PRO", "OT", "الأمثال", "Proverbs", "سفر الأمثال|امثال|أمثال|أم", "Prov|Prv|Pr"),
    (21, "ECC", "OT", "الجامعة", "Ecclesiastes", "سفر الجامعة|جامعة|جا", "Eccl|Ecc|Ec|Qoh"),
    (22, "SNG", "OT", "نشيد الأنشاد", "Song of Solomon", "نشيد الانشاد|نشيد الإنشاد|نشيد|نش", "Song|Song of Songs|SOS|So"),
    (23, "ISA", "OT", "إشعياء", "Isaiah", "سفر إشعياء|اشعياء|اشعيا|إشعيا|إش", "Isa|Is"),
    (24, "JER", "OT", "إرميا", "Jeremiah", "سفر إرميا|ارميا|إرميا النبي|إر", "Jer|Je|Jr"),
    (25, "LAM", "OT", "مراثي إرميا", "Lamentations", "مراثي ارميا|المراثي|مر", "Lam|La"),
    (26, "EZK", "OT", "حزقيال", "Ezekiel", "سفر حزقيال|حز", "Ezek|Eze|Ezk"),
    (27, "DAN", "OT", "دانيال", "Daniel", "سفر دانيال|دا", "Dan|Da|Dn"),
    (28, "HOS", "OT", "هوشع", "Hosea", "سفر هوشع|هو", "Hos|Ho"),
    (29, "JOL", "OT", "يوئيل", "Joel", "سفر يوئيل|يوئ", "Joe|Jl"),
    (30, "AMO", "OT", "عاموس", "Amos", "سفر عاموس|عا", "Am"),
    (31, "OBA", "OT", "عوبديا", "Obadiah", "سفر عوبديا|عو", "Obad|Ob"),
    (32, "JON", "OT", "يونان", "Jonah", "سفر يونان|يون", "Jon|Jnh"),
    (33, "MIC", "OT", "ميخا", "Micah", "سفر ميخا|مي", "Mic|Mc"),
    (34, "NAM", "OT", "ناحوم", "Nahum", "سفر ناحوم|نا", "Nah|Na"),
    (35, "HAB", "OT", "حبقوق", "Habakkuk", "سفر حبقوق|حب", "Hab|Hb"),
    (36, "ZEP", "OT", "صفنيا", "Zephaniah", "سفر صفنيا|صف", "Zeph|Zep|Zp"),
    (37, "HAG", "OT", "حجي", "Haggai", "سفر حجي|حج", "Hag|Hg"),
    (38, "ZEC", "OT", "زكريا", "Zechariah", "سفر زكريا|زك", "Zech|Zec|Zc"),
    (39, "MAL", "OT", "ملاخي", "Malachi", "سفر ملاخي|مل", "Mal|Ml"),
    (40, "MAT", "NT", "متى", "Matthew", "إنجيل متى|انجيل متى|البشير متى|مت", "Matt|Mt"),
    (41, "MRK", "NT", "مرقس", "Mark", "إنجيل مرقس|انجيل مرقس|البشير مرقس|مرق", "Mrk|Mk|Mr"),
    (42, "LUK", "NT", "لوقا", "Luke", "إنجيل لوقا|انجيل لوقا|البشير لوقا|لو", "Luk|Lk"),
    (43, "JHN", "NT", "يوحنا", "John", "إنجيل يوحنا|انجيل يوحنا|البشير يوحنا|يو", "Jn|Jhn|Joh"),
    (44, "ACT", "NT", "أعمال الرسل", "Acts", "اعمال الرسل|سفر الأعمال|أعمال|اعمال|أع", "Act|Ac"),
    (45, "ROM", "NT", "رومية", "Romans", "رسالة رومية|روميه|رو", "Rom|Ro|Rm"),
    (46, "1CO", "NT", "كورنثوس الأولى", "1 Corinthians", "كورنثوس الاولى|١ كورنثوس|1 كورنثوس|١كو|1كو", "1 Cor|1Cor|1Co|I Corinthians|First Corinthians"),
    (47, "2CO", "NT", "كورنثوس الثانية", "2 Corinthians", "كورنثوس التانية|كورنثوس الثانيه|٢ كورنثوس|2 كورنثوس|٢كو|2كو", "2 Cor|2Cor|2Co|II Corinthians|Second Corinthians"),
    (48, "GAL", "NT", "غلاطية", "Galatians", "رسالة غلاطية|غلاطيه|غل", "Gal|Ga"),
    (49, "EPH", "NT", "أفسس", "Ephesians", "رسالة أفسس|افسس|أف", "Eph|Ephes"),
    (50, "PHP", "NT", "فيلبي", "Philippians", "رسالة فيلبي|فيليبي|في", "Phil|Php|Pp"),
    (51, "COL", "NT", "كولوسي", "Colossians", "رسالة كولوسي|كولوسى|كو", "Col|Co"),
    (52, "1TH", "NT", "تسالونيكي الأولى", "1 Thessalonians", "تسالونيكي الاولى|١ تسالونيكي|1 تسالونيكي|١تس", "1 Thess|1Thess|1Th|I Thessalonians"),
    (53, "2TH", "NT", "تسالونيكي الثانية", "2 Thessalonians", "تسالونيكي التانية|٢ تسالونيكي|2 تسالونيكي|٢تس", "2 Thess|2Thess|2Th|II Thessalonians"),
    (54, "1TI", "NT", "تيموثاوس الأولى", "1 Timothy", "تيموثاوس الاولى|١ تيموثاوس|1 تيموثاوس|١تي", "1 Tim|1Tim|1Ti|I Timothy"),
    (55, "2TI", "NT", "تيموثاوس الثانية", "2 Timothy", "تيموثاوس التانية|٢ تيموثاوس|2 تيموثاوس|٢تي", "2 Tim|2Tim|2Ti|II Timothy"),
    (56, "TIT", "NT", "تيطس", "Titus", "رسالة تيطس|تي", "Tit|Ti"),
    (57, "PHM", "NT", "فليمون", "Philemon", "رسالة فليمون|فل", "Phlm|Phm|Pm"),
    (58, "HEB", "NT", "العبرانيين", "Hebrews", "رسالة العبرانيين|عبرانيين|عب", "Heb|He"),
    (59, "JAS", "NT", "يعقوب", "James", "رسالة يعقوب|يع", "Jas|Jm"),
    (60, "1PE", "NT", "بطرس الأولى", "1 Peter", "بطرس الاولى|١ بطرس|1 بطرس|١بط", "1 Pet|1Pet|1Pe|1Pt|I Peter"),
    (61, "2PE", "NT", "بطرس الثانية", "2 Peter", "بطرس التانية|٢ بطرس|2 بطرس|٢بط", "2 Pet|2Pet|2Pe|2Pt|II Peter"),
    (62, "1JN", "NT", "يوحنا الأولى", "1 John", "يوحنا الاولى|رسالة يوحنا الأولى|١ يوحنا|1 يوحنا|١يو", "1 John|1John|1Jn|1Jo|I John"),
    (63, "2JN", "NT", "يوحنا الثانية", "2 John", "يوحنا التانية|رسالة يوحنا الثانية|٢ يوحنا|2 يوحنا|٢يو", "2 John|2John|2Jn|2Jo|II John"),
    (64, "3JN", "NT", "يوحنا الثالثة", "3 John", "يوحنا التالتة|رسالة يوحنا الثالثة|٣ يوحنا|3 يوحنا|٣يو", "3 John|3John|3Jn|3Jo|III John"),
    (65, "JUD", "NT", "يهوذا", "Jude", "رسالة يهوذا|يه", "Jude|Jud|Jd"),
    (66, "REV", "NT", "رؤيا يوحنا", "Revelation", "سفر الرؤيا|الرؤيا|رؤيا|رؤ", "Rev|Re|The Revelation"),
]

BOOK_CODE_TO_ID = {b[1]: b[0] for b in CANONICAL_BOOKS}

ARABIC_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED]")


def normalize_arabic(text: str) -> str:
    if not text:
        return ""
    s = ARABIC_DIACRITICS_RE.sub("", text)
    s = s.replace("ٱ", "ا").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا")
    s = s.replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي")
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip().lower()
    return s


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 100_000:
        print(f"Using cached dataset: {dest}")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {url} -> {dest} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "ChurchAIPresenter/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp, open(dest, "wb") as f:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            f.write(chunk)
    print(f"Downloaded {dest.stat().st_size} bytes")


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS translations (
            code TEXT PRIMARY KEY,
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            language TEXT NOT NULL,
            direction TEXT NOT NULL,
            license TEXT NOT NULL,
            source_name TEXT NOT NULL,
            source_url TEXT NOT NULL,
            attribution TEXT NOT NULL,
            book_count INTEGER NOT NULL DEFAULT 0,
            chapter_count INTEGER NOT NULL DEFAULT 0,
            verse_count INTEGER NOT NULL DEFAULT 0,
            imported_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS books (
            id INTEGER PRIMARY KEY,
            code TEXT NOT NULL UNIQUE,
            testament TEXT NOT NULL CHECK(testament IN ('OT','NT')),
            name_ar TEXT NOT NULL,
            name_en TEXT NOT NULL,
            aliases_ar TEXT NOT NULL,
            aliases_en TEXT NOT NULL,
            chapter_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS verses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            translation_code TEXT NOT NULL,
            book_id INTEGER NOT NULL,
            book_code TEXT NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            text TEXT NOT NULL,
            text_normalized TEXT NOT NULL,
            FOREIGN KEY (translation_code) REFERENCES translations(code),
            FOREIGN KEY (book_id) REFERENCES books(id),
            UNIQUE(translation_code, book_code, chapter, verse)
        );

        CREATE INDEX IF NOT EXISTS idx_verses_lookup
            ON verses(translation_code, book_code, chapter, verse);
        CREATE INDEX IF NOT EXISTS idx_verses_book_id
            ON verses(translation_code, book_id, chapter);

        CREATE VIRTUAL TABLE IF NOT EXISTS verses_fts USING fts5(
            translation_code UNINDEXED,
            book_code UNINDEXED,
            chapter UNINDEXED,
            verse UNINDEXED,
            text,
            text_normalized,
            content='verses',
            content_rowid='id'
        );

        CREATE TABLE IF NOT EXISTS favorite_verses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            translation_code TEXT NOT NULL,
            book_code TEXT NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            note TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(translation_code, book_code, chapter, verse)
        );

        CREATE TABLE IF NOT EXISTS verse_collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS verse_collection_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            collection_id INTEGER NOT NULL REFERENCES verse_collections(id) ON DELETE CASCADE,
            translation_code TEXT NOT NULL,
            book_code TEXT NOT NULL,
            chapter INTEGER NOT NULL,
            verse_start INTEGER NOT NULL,
            verse_end INTEGER NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS hymns (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            title_normalized TEXT NOT NULL,
            language TEXT NOT NULL CHECK(language IN ('ar','cop','en','bilingual')),
            category TEXT NOT NULL DEFAULT 'Worship',
            keywords TEXT DEFAULT '',
            author TEXT DEFAULT 'Traditional / Unknown',
            source TEXT DEFAULT 'Public Domain Collection',
            license TEXT NOT NULL DEFAULT 'Public Domain',
            attribution TEXT DEFAULT '',
            is_favorite INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS hymn_slides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hymn_id INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
            slide_order INTEGER NOT NULL,
            section_type TEXT NOT NULL DEFAULT 'verse',
            label TEXT NOT NULL DEFAULT '',
            text_primary TEXT NOT NULL,
            text_secondary TEXT DEFAULT ''
        );

        CREATE INDEX IF NOT EXISTS idx_hymn_slides_hymn ON hymn_slides(hymn_id, slide_order);

        CREATE TABLE IF NOT EXISTS hymn_collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS hymn_collection_items (
            collection_id INTEGER NOT NULL REFERENCES hymn_collections(id) ON DELETE CASCADE,
            hymn_id INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
            sort_order INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (collection_id, hymn_id)
        );

        CREATE TABLE IF NOT EXISTS presentation_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_type TEXT NOT NULL,
            title TEXT NOT NULL,
            reference TEXT DEFAULT '',
            content_preview TEXT DEFAULT '',
            payload_json TEXT NOT NULL,
            source_trigger TEXT DEFAULT 'manual',
            presented_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS ai_action_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transcript TEXT NOT NULL,
            intent TEXT NOT NULL,
            confidence REAL NOT NULL,
            action_taken TEXT NOT NULL,
            reference TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'suggested',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        """
    )


def import_vpl_zip(
    conn: sqlite3.Connection,
    zip_path: Path,
    xml_filename: str,
    translation_meta: dict,
) -> tuple[int, int, int]:
    code = translation_meta["code"]
    conn.execute("DELETE FROM verses WHERE translation_code = ?", (code,))
    conn.execute(
        """
        INSERT OR REPLACE INTO translations
            (code, name_ar, name_en, language, direction, license, source_name, source_url, attribution)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            code,
            translation_meta["name_ar"],
            translation_meta["name_en"],
            translation_meta["language"],
            translation_meta["direction"],
            translation_meta["license"],
            translation_meta["source_name"],
            translation_meta["source_url"],
            translation_meta["attribution"],
        ),
    )

    with zipfile.ZipFile(zip_path, "r") as zf:
        xml_bytes = zf.read(xml_filename)

    root = ET.fromstring(xml_bytes)
    rows = []
    chapters_seen = set()
    books_seen = set()

    for elem in root.findall(".//v"):
        book_code = elem.attrib.get("b", "").strip()
        if book_code not in BOOK_CODE_TO_ID:
            continue
        book_id = BOOK_CODE_TO_ID[book_code]
        chapter = int(elem.attrib["c"])
        verse = int(elem.attrib["v"])
        raw_text = "".join(elem.itertext()).strip()
        # Collapse whitespace cleanly
        text = re.sub(r"\s+", " ", raw_text).strip()
        if not text:
            continue
        norm = normalize_arabic(text) if translation_meta["language"] == "ar" else re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text)).strip().lower()
        rows.append((code, book_id, book_code, chapter, verse, text, norm))
        books_seen.add(book_code)
        chapters_seen.add((book_code, chapter))

    conn.executemany(
        """
        INSERT OR REPLACE INTO verses
            (translation_code, book_id, book_code, chapter, verse, text, text_normalized)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )

    conn.execute(
        """
        UPDATE translations
        SET book_count = ?, chapter_count = ?, verse_count = ?, imported_at = datetime('now')
        WHERE code = ?
        """,
        (len(books_seen), len(chapters_seen), len(rows), code),
    )
    return len(books_seen), len(chapters_seen), len(rows)


def main() -> None:
    SOURCES_DIR.mkdir(parents=True, exist_ok=True)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)

    svd_zip = SOURCES_DIR / "arb-vd_vpl.zip"
    web_zip = SOURCES_DIR / "eng-web_vpl.zip"

    # Prefer /tmp cached downloads if present so offline/re-runs are instant
    for tmp_name, dest in [("arb-vd_vpl.zip", svd_zip), ("eng-web_vpl.zip", web_zip)]:
        tmp_path = Path("/tmp") / tmp_name
        if not dest.exists() and tmp_path.exists():
            dest.write_bytes(tmp_path.read_bytes())

    download_file(SVD_URL, svd_zip)
    download_file(WEB_URL, web_zip)

    conn = sqlite3.connect(str(DB_PATH))
    init_schema(conn)

    # Populate canonical 66 books
    for bid, code, testament, name_ar, name_en, aliases_ar, aliases_en in CANONICAL_BOOKS:
        conn.execute(
            """
            INSERT OR REPLACE INTO books (id, code, testament, name_ar, name_en, aliases_ar, aliases_en)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (bid, code, testament, name_ar, name_en, aliases_ar, aliases_en),
        )

    svd_counts = import_vpl_zip(
        conn,
        svd_zip,
        "arb-vd_vpl.xml",
        {
            "code": "SVD",
            "name_ar": "ترجمة سميث وفان دايك (الفانديك)",
            "name_en": "Arabic Smith & Van Dyck (SVD)",
            "language": "ar",
            "direction": "rtl",
            "license": "Public Domain",
            "source_name": "eBible.org (arb-vd) / Syrian Mission & American Bible Society",
            "source_url": "https://ebible.org/Scriptures/details.php?id=arb-vd",
            "attribution": "Arabic Van Dyck translation of the Holy Bible (1865). Public Domain.",
        },
    )

    web_counts = import_vpl_zip(
        conn,
        web_zip,
        "eng-web_vpl.xml",
        {
            "code": "WEB",
            "name_ar": "الترجمة الإنجليزية العالمية (WEB)",
            "name_en": "World English Bible (WEB)",
            "language": "en",
            "direction": "ltr",
            "license": "Public Domain (eBible.org)",
            "source_name": "eBible.org (eng-web)",
            "source_url": "https://ebible.org/Scriptures/details.php?id=eng-web",
            "attribution": "The World English Bible is in the Public Domain. 'World English Bible' is a Trademark of eBible.org.",
        },
    )

    # Update chapter_count on books from SVD canonical verses
    conn.execute(
        """
        UPDATE books
        SET chapter_count = (
            SELECT COUNT(DISTINCT chapter)
            FROM verses
            WHERE verses.book_id = books.id AND verses.translation_code = 'SVD'
        )
        """
    )

    # Rebuild FTS5 index cleanly
    conn.execute("INSERT INTO verses_fts(verses_fts) VALUES('rebuild')")

    # Default settings
    defaults = [
        ("ui_language", "ar"),
        ("default_translation", "SVD"),
        ("ai_mode", "hybrid"),
        ("auto_display", "false"),
        ("confidence_threshold", "0.82"),
        ("privacy_store_transcripts", "false"),
        ("projector_bg", "/src/assets/images/sanctuary_midnight_indigo_1796670990283.jpg"),
        ("projector_font_size", "48"),
        ("projector_text_color", "#F8FAFC"),
        ("projector_fade_ms", "350"),
    ]
    conn.executemany(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)", defaults
    )

    conn.commit()
    try:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except Exception:
        pass
    conn.close()

    print(f"SVD imported: books={svd_counts[0]}, chapters={svd_counts[1]}, verses={svd_counts[2]}")
    print(f"WEB imported: books={web_counts[0]}, chapters={web_counts[1]}, verses={web_counts[2]}")
    print(f"Database ready at {DB_PATH}")


if __name__ == "__main__":
    main()
