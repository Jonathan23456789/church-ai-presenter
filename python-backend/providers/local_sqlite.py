from __future__ import annotations

import json
import time
from typing import Any

from database import get_connection
from .base import ProviderStatusInfo, UniversalHymnResult, normalize_arabic


def search_local_sqlite(
    variants: list[str], lang_filter: str = "all", want_coptic: bool = False
) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
    started = time.perf_counter()
    conn = get_connection()
    seen_ids: set[int] = set()
    rows: list[Any] = []

    try:
        lang_clause = ""
        lang_param: list[str] = []
        target_lang = "cop" if want_coptic else (lang_filter if lang_filter != "all" else "")
        if target_lang:
            lang_clause = " AND (h.language = ? OR h.language = 'bilingual')"
            lang_param = [target_lang]

        for term in variants:
            norm = normalize_arabic(term)
            like = f"%{norm}%"
            sql = f"""
                SELECT h.*
                FROM hymns h
                WHERE (
                    LOWER(h.title) LIKE ?
                    OR h.title_normalized LIKE ?
                    OR LOWER(COALESCE(h.title_en, '')) LIKE ?
                    OR LOWER(COALESCE(h.transliteration, '')) LIKE ?
                    OR LOWER(COALESCE(h.keywords, '')) LIKE ?
                    OR LOWER(COALESCE(h.lyrics_ar, '')) LIKE ?
                    OR LOWER(COALESCE(h.lyrics_en, '')) LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM hymn_slides hs
                        WHERE hs.hymn_id = h.id
                        AND (LOWER(hs.text_primary) LIKE ? OR LOWER(COALESCE(hs.text_secondary, '')) LIKE ?)
                    )
                ) {lang_clause}
                ORDER BY h.use_count DESC, h.id ASC
                LIMIT 12
            """
            params = [like] * 9 + lang_param
            for r in conn.execute(sql, params).fetchall():
                if r["id"] not in seen_ids:
                    seen_ids.add(r["id"])
                    rows.append(r)

        results: list[UniversalHymnResult] = []
        for idx, r in enumerate(rows):
            slides_rows = conn.execute(
                "SELECT id, slide_order, section_type, label, text_primary, text_secondary FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_order ASC",
                (r["id"],),
            ).fetchall()
            slides = [dict(sr) for sr in slides_rows]
            source_str = f"{r['source'] or ''} {r['category'] or ''}".lower()
            is_vv = "verseview" in source_str or "tasbeehna" in source_str
            translations: list[str] = []
            if r["lyrics_ar"]:
                translations.append("Arabic")
            if r["lyrics_en"]:
                translations.append("English")
            if r["lyrics_cop"]:
                translations.append("Coptic")

            results.append(
                UniversalHymnResult(
                    id=f"local-{r['id']}",
                    providerId="local_sqlite",
                    providerName="VerseVIEW / Local SQLite Archive" if is_vv else "Local SQLite Hymn Library",
                    title=r["title"],
                    title_ar=r["title_ar"] or "",
                    title_en=r["title_en"] or "",
                    title_cop=r["title_cop"] or "",
                    language=r["language"] or "ar",
                    snippet=(slides[0]["text_primary"][:180] if slides else (r["lyrics_ar"] or r["lyrics_en"] or "")[:180]),
                    sourceUrl="",
                    translationsAvailable=translations or ["Arabic"],
                    copyrightStatus=r["copyright_info"] or r["license"] or "Local Library",
                    license=r["license"] or "Local Library",
                    canImportLyrics=True,
                    author=r["author"] or "",
                    category=r["category"] or "",
                    transliteration=r["transliteration"] or "",
                    localHymnId=r["id"],
                    slides=slides,
                    matchScore=max(0.75, 0.99 - idx * 0.03),
                )
            )

        elapsed = int((time.perf_counter() - started) * 1000)
        return (
            ProviderStatusInfo(
                providerId="local_sqlite",
                providerName="Local SQLite & VerseVIEW DB",
                status="ok",
                resultCount=len(results),
                latencyMs=elapsed,
                message="Offline-ready local & imported VerseVIEW database",
            ),
            results,
        )
    finally:
        conn.close()
