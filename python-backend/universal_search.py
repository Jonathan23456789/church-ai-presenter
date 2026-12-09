from __future__ import annotations

import asyncio
import hashlib
import json
import re
from dataclasses import asdict
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

import httpx

from database import get_connection
from providers import (
    ProviderStatusInfo,
    UniversalHymnResult,
    UniversalSearchResponse,
    build_search_variants,
    normalize_arabic,
    search_hymnal_net,
    search_local_sqlite,
    search_nfgm,
    search_silk_road,
    search_st_takla,
    search_tasbeha_org,
)

CACHE_TTL_HOURS = 6
ProgressCallback = Callable[[ProviderStatusInfo], Awaitable[None] | None]


async def _emit(cb: ProgressCallback | None, status: ProviderStatusInfo) -> None:
    if not cb:
        return
    res = cb(status)
    if asyncio.iscoroutine(res):
        await res


def _compute_content_hash(lyrics_text: str) -> str:
    return hashlib.sha256(normalize_arabic(lyrics_text).encode("utf-8")).hexdigest()[:24]


async def run_universal_search(
    query: str,
    language: str = "all",
    allow_online: bool = True,
    on_progress: ProgressCallback | None = None,
) -> UniversalSearchResponse:
    q = (query or "").strip()
    lang_filter = language if language in ("all", "ar", "en", "cop") else "all"
    meta = build_search_variants(q)
    cleaned = meta["cleaned"]
    normalized = meta["normalized"]
    variants: list[str] = meta["variants"]
    topic_terms: list[str] = meta["topic_terms"]
    want_coptic: bool = meta["want_coptic"]

    cache_key = hashlib.sha256(
        f"{normalized}::{lang_filter}::{'online' if allow_online else 'offline'}".encode("utf-8")
    ).hexdigest()

    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT results_json, providers_status_json FROM universal_search_cache WHERE cache_key = ? AND expires_at > datetime('now')",
            (cache_key,),
        ).fetchone()
        if row:
            providers = [ProviderStatusInfo(**p) for p in json.loads(row["providers_status_json"])]
            results = [UniversalHymnResult(**r) for r in json.loads(row["results_json"])]
            for p in providers:
                await _emit(on_progress, p)
            return UniversalSearchResponse(
                query=q,
                normalizedQuery=normalized,
                expandedTerms=list(dict.fromkeys(variants + topic_terms)),
                internetAvailable=any(p.providerId != "local_sqlite" and p.status == "ok" for p in providers),
                fromCache=True,
                fallbackUsed=False,
                results=results,
                providers=providers,
                timestamp=datetime.now(timezone.utc).isoformat(),
            )
    finally:
        conn.close()

    all_local_variants = list(dict.fromkeys(variants + topic_terms))
    local_status, local_results = search_local_sqlite(all_local_variants, lang_filter, want_coptic)
    await _emit(on_progress, local_status)

    providers_status: list[ProviderStatusInfo] = [local_status]
    all_results: list[UniversalHymnResult] = list(local_results)
    fallback_used = False

    if allow_online:
        primary_term = variants[0] if variants else cleaned
        async with httpx.AsyncClient(follow_redirects=True) as client:

            async def _run_task(
                coro: Awaitable[tuple[ProviderStatusInfo, list[UniversalHymnResult]]]
            ) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
                st, res_list = await coro
                await _emit(on_progress, st)
                return st, res_list

            tasks = [
                _run_task(search_st_takla(client, primary_term)),
                _run_task(search_hymnal_net(client, primary_term)),
                _run_task(search_tasbeha_org(client, primary_term)),
                _run_task(search_nfgm(client, all_local_variants)),
                _run_task(search_silk_road(client, primary_term)),
            ]
            settled = await asyncio.gather(*tasks, return_exceptions=True)
            for item in settled:
                if isinstance(item, tuple):
                    st, res_list = item
                    providers_status.append(st)
                    all_results.extend(res_list)

            vv_status = ProviderStatusInfo(
                providerId="verseview_online",
                providerName="VerseVIEW Online Portal",
                status="restricted",
                resultCount=0,
                latencyMs=1,
                message="verseview.com does not expose a public song-search API; imported VerseVIEW DBs are searched in Local SQLite.",
            )
            await _emit(on_progress, vv_status)
            providers_status.append(vv_status)

            tb_status = next((p for p in providers_status if p.providerId == "tasbeha_org"), None)
            en_topic = next((t for t in topic_terms if re.match(r"^[a-z]+$", t, re.I)), None)
            if en_topic and (want_coptic or (tb_status and tb_status.resultCount == 0)):
                _, tb_topic_res = await search_tasbeha_org(client, en_topic)
                if tb_topic_res:
                    all_results.extend(tb_topic_res)
                    if tb_status:
                        tb_status.resultCount += len(tb_topic_res)
                        tb_status.message = f'Matched via topic term "{en_topic}"'

            if len(all_results) < 2:
                fallback_used = True
                alt_terms = [
                    t
                    for t in (variants[1:] + topic_terms[:2] + [" ".join(cleaned.split()[:3])])
                    if t and t != primary_term and len(t) >= 2
                ]
                for alt in alt_terms[:2]:
                    alt_settled = await asyncio.gather(
                        search_st_takla(client, alt),
                        search_hymnal_net(client, alt),
                        search_tasbeha_org(client, alt),
                        return_exceptions=True,
                    )
                    for item in alt_settled:
                        if isinstance(item, tuple):
                            for r in item[1]:
                                r.matchScore *= 0.9
                                all_results.append(r)
                    if len(all_results) >= 4:
                        break

    if lang_filter != "all":
        filtered = [
            r
            for r in all_results
            if r.language == lang_filter
            or r.language == "bilingual"
            or (
                lang_filter == "cop"
                and bool(re.search(r"tasbeha|coptic|قبط", f"{r.providerName} {r.category} {r.title}", re.I))
            )
        ]
        if filtered:
            all_results = filtered

    deduped: list[UniversalHymnResult] = []
    seen_keys: set[str] = set()
    for r in sorted(all_results, key=lambda x: x.matchScore, reverse=True):
        key = r.sourceUrl if r.sourceUrl else f"{r.providerId}::{normalize_arabic(r.title)}"
        if key not in seen_keys:
            seen_keys.add(key)
            deduped.append(r)

    internet_available = any(p.providerId != "local_sqlite" and p.status == "ok" for p in providers_status)

    conn = get_connection()
    try:
        conn.execute(
            f"""
            INSERT OR REPLACE INTO universal_search_cache
            (cache_key, query, results_json, providers_status_json, expires_at)
            VALUES (?, ?, ?, ?, datetime('now', '+{CACHE_TTL_HOURS} hours'))
            """,
            (
                cache_key,
                q,
                json.dumps([asdict(r) for r in deduped], ensure_ascii=False),
                json.dumps([asdict(p) for p in providers_status], ensure_ascii=False),
            ),
        )
        conn.commit()
    finally:
        conn.close()

    return UniversalSearchResponse(
        query=q,
        normalizedQuery=normalized,
        expandedTerms=list(dict.fromkeys(variants + topic_terms)),
        internetAvailable=internet_available,
        fromCache=False,
        fallbackUsed=fallback_used,
        results=deduped,
        providers=providers_status,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


def import_result_to_sqlite(item: dict[str, Any]) -> dict[str, Any]:
    slides = item.get("slides") or []
    if not slides:
        raise ValueError("Cannot import hymn without retrieved lyrics/slides")

    joined = "\n\n".join(str(s.get("text_primary", "")) for s in slides)
    content_hash = _compute_content_hash(joined)
    title = str(item.get("title") or "").strip()
    if not title:
        raise ValueError("Hymn title is required")

    conn = get_connection()
    try:
        existing = conn.execute("SELECT id FROM hymns WHERE content_hash = ?", (content_hash,)).fetchone()
        if existing:
            return {"hymnId": existing["id"], "alreadyExisted": True}

        norm_title = normalize_arabic(item.get("title_ar") or title)
        variant = conn.execute("SELECT id FROM hymns WHERE title_normalized = ?", (norm_title,)).fetchone()
        is_ar = bool(re.search(r"[\u0600-\u06FF]", joined))
        lyrics_ar = joined if is_ar else ""
        lyrics_en = joined if not is_ar else ""

        cur = conn.execute(
            """
            INSERT INTO hymns (
                title, title_normalized, title_ar, title_en, title_cop,
                lyrics_ar, lyrics_en, transliteration, language, category,
                keywords, author, source, license, copyright_info, attribution,
                duplicate_of_id, content_hash
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                norm_title,
                item.get("title_ar") or (title if is_ar else ""),
                item.get("title_en") or (title if not is_ar else ""),
                item.get("title_cop") or "",
                lyrics_ar,
                lyrics_en,
                item.get("transliteration") or "",
                item.get("language") or ("ar" if is_ar else "en"),
                item.get("category") or item.get("providerName") or "Online Import",
                f"{title} {item.get('transliteration') or ''} {item.get('author') or ''}".strip(),
                item.get("author") or item.get("providerName") or "",
                f"{item.get('providerName')} ({item.get('sourceUrl')})" if item.get("sourceUrl") else (item.get("providerName") or "Online"),
                item.get("license") or "Imported Online Hymn",
                item.get("copyrightStatus") or "",
                f"{item.get('author') or item.get('providerName')} · {item.get('sourceUrl') or ''}".strip(" ·"),
                variant["id"] if variant else None,
                content_hash,
            ),
        )
        hymn_id = cur.lastrowid
        for idx, s in enumerate(slides, start=1):
            conn.execute(
                """
                INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary, text_secondary)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    hymn_id,
                    s.get("slide_order") or idx,
                    s.get("section_type") or "verse",
                    s.get("label") or f"Slide {idx}",
                    s.get("text_primary") or "",
                    s.get("text_secondary") or "",
                ),
            )
        conn.commit()
        return {"hymnId": hymn_id, "alreadyExisted": False}
    finally:
        conn.close()


def submit_missing_hymn_request(query: str, language: str = "ar", notes: str = "", requester_url: str = "") -> dict[str, Any]:
    conn = get_connection()
    try:
        cur = conn.execute(
            "INSERT INTO missing_hymn_requests (query, language, notes, requester_url) VALUES (?, ?, ?, ?)",
            (query.strip(), language.strip() or "ar", notes.strip(), requester_url.strip()),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM missing_hymn_requests WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)
    finally:
        conn.close()


def list_missing_hymn_requests(limit: int = 30) -> list[dict[str, Any]]:
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM missing_hymn_requests ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
