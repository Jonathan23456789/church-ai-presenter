from __future__ import annotations

import hashlib
import re
import time
from urllib.parse import quote

import httpx
from bs4 import BeautifulSoup

from .base import REQUEST_TIMEOUT_SEC, USER_AGENT, ProviderStatusInfo, UniversalHymnResult, split_text_to_slides


async def search_tasbeha_org(
    client: httpx.AsyncClient, query: str
) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
    started = time.perf_counter()
    url = f"https://www.tasbeha.org/hymn_library/search?q={quote(query)}"
    try:
        resp = await client.get(
            url,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "ar-EG,ar;q=0.9,en;q=0.8"},
            timeout=REQUEST_TIMEOUT_SEC,
        )
        elapsed = int((time.perf_counter() - started) * 1000)
        if resp.status_code >= 400:
            return (
                ProviderStatusInfo(
                    providerId="tasbeha_org",
                    providerName="Tasbeha.org (Coptic / Arabic / English)",
                    status="restricted" if resp.status_code in (403, 429) else "error",
                    resultCount=0,
                    latencyMs=elapsed,
                    message=f"HTTP {resp.status_code}",
                ),
                [],
            )

        soup = BeautifulSoup(resp.text, "lxml")
        results: list[UniversalHymnResult] = []
        seen: set[str] = set()
        for row in soup.select("li.cp-row"):
            link = row.select_one("a[href^='/hymn_library/view/']")
            if not link:
                continue
            href = link.get("href", "")
            if not href or href in seen:
                continue
            seen.add(href)
            en_title = link.get_text(" ", strip=True)
            ar_el = row.select_one(".cp-ar")
            ar_title = ar_el.get_text(" ", strip=True) if ar_el else ""
            combined = f"{ar_title} ({en_title})" if ar_title else en_title
            h_id = hashlib.md5(href.encode("utf-8")).hexdigest()[:10]

            results.append(
                UniversalHymnResult(
                    id=f"tasbeha-{h_id}",
                    providerId="tasbeha_org",
                    providerName="Tasbeha.org (Coptic Hymn Library)",
                    title=combined,
                    title_ar=ar_title,
                    title_en=en_title,
                    language="bilingual" if ar_title else "cop",
                    snippet=f"{en_title} — {ar_title}" if ar_title else en_title,
                    sourceUrl=f"https://www.tasbeha.org{href}",
                    translationsAvailable=["Coptic", "English"] + (["Arabic"] if ar_title else []),
                    copyrightStatus="Tasbeha.org Coptic Hymn Library (Public liturgical texts)",
                    license="Tasbeha.org Liturgical Archive",
                    canImportLyrics=True,
                    category="Coptic Liturgical",
                    matchScore=max(0.68, 0.90 - len(results) * 0.03),
                )
            )
            if len(results) >= 10:
                break

        return (
            ProviderStatusInfo(
                providerId="tasbeha_org",
                providerName="Tasbeha.org (Coptic / Arabic / English)",
                status="ok",
                resultCount=len(results),
                latencyMs=elapsed,
            ),
            results,
        )
    except Exception as exc:
        elapsed = int((time.perf_counter() - started) * 1000)
        return (
            ProviderStatusInfo(
                providerId="tasbeha_org",
                providerName="Tasbeha.org (Coptic / Arabic / English)",
                status="offline",
                resultCount=0,
                latencyMs=elapsed,
                message=str(exc),
            ),
            [],
        )


def extract_tasbeha_org(html: str, url_str: str) -> UniversalHymnResult:
    soup = BeautifulSoup(html, "lxml")
    en_el = soup.select_one("h1.hp-en")
    ar_el = soup.select_one("span.hp-ar")
    en_title = en_el.get_text(" ", strip=True) if en_el else ""
    ar_title = ar_el.get_text(" ", strip=True) if ar_el else ""
    title = f"{ar_title} ({en_title})" if ar_title else (en_title or "Coptic Hymn")

    slides = []
    for idx, para in enumerate(soup.select("div.sync-para"), start=1):
        en_txt = (para.select_one(".hp-prose-en").get_text("\n", strip=True) if para.select_one(".hp-prose-en") else "")
        ar_txt = (para.select_one(".hp-prose-ar").get_text("\n", strip=True) if para.select_one(".hp-prose-ar") else "")
        cop_txt = (para.select_one(".hp-prose-cop").get_text("\n", strip=True) if para.select_one(".hp-prose-cop") else "")
        primary = ar_txt or en_txt or cop_txt
        secondary = en_txt if (ar_txt and en_txt) else ""
        if not primary:
            continue
        slide: dict[str, str | int] = {
            "slide_order": len(slides) + 1,
            "section_type": "verse",
            "label": f"المقطع {idx}" if ar_txt else f"Stanza {idx}",
            "text_primary": primary,
        }
        if secondary:
            slide["text_secondary"] = secondary
        slides.append(slide)

    if not slides:
        body_el = soup.select_one(".sync-body")
        if body_el:
            txt = body_el.get_text("\n", strip=True)
            slides = split_text_to_slides(txt, is_arabic=bool(re.search(r"[\u0600-\u06FF]", txt)))

    if not slides:
        raise ValueError("Could not extract lyrics blocks from Tasbeha.org page")

    h_id = hashlib.md5(url_str.encode("utf-8")).hexdigest()[:10]
    return UniversalHymnResult(
        id=f"tasbeha-{h_id}",
        providerId="tasbeha_org",
        providerName="Tasbeha.org (Coptic Hymn Library)",
        title=title,
        title_ar=ar_title,
        title_en=en_title,
        language="bilingual" if ar_title else "cop",
        snippet=str(slides[0]["text_primary"])[:180],
        sourceUrl=url_str,
        translationsAvailable=["Coptic", "English"] + (["Arabic"] if ar_title else []),
        copyrightStatus="Tasbeha.org Coptic Hymn Library",
        license="Tasbeha.org Liturgical Archive",
        canImportLyrics=True,
        category="Coptic Liturgical",
        slides=slides,
        matchScore=1.0,
    )
