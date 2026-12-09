from __future__ import annotations

import html as html_lib
import re
import time
from urllib.parse import quote, urlparse

import httpx
from bs4 import BeautifulSoup

from .base import REQUEST_TIMEOUT_SEC, USER_AGENT, ProviderStatusInfo, UniversalHymnResult, split_text_to_slides


async def search_silk_road(
    client: httpx.AsyncClient, query: str
) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
    started = time.perf_counter()
    url = f"https://silkroadhymns.org/wp-json/wp/v2/search?search={quote(query)}&per_page=8"
    try:
        resp = await client.get(url, headers={"Accept": "application/json"}, timeout=REQUEST_TIMEOUT_SEC)
        elapsed = int((time.perf_counter() - started) * 1000)
        if resp.status_code >= 400:
            return (
                ProviderStatusInfo(
                    providerId="silk_road",
                    providerName="Silk Road Hymns",
                    status="restricted" if resp.status_code in (403, 429) else "error",
                    resultCount=0,
                    latencyMs=elapsed,
                    message=f"HTTP {resp.status_code}",
                ),
                [],
            )

        items = resp.json()
        results: list[UniversalHymnResult] = []
        for idx, item in enumerate(items):
            title = html_lib.unescape(str(item.get("title", "")))
            is_ar = bool(re.search(r"[\u0600-\u06FF]", title))
            results.append(
                UniversalHymnResult(
                    id=f"silkroad-{item.get('id')}",
                    providerId="silk_road",
                    providerName="Silk Road Hymns",
                    title=title,
                    language="ar" if is_ar else "bilingual",
                    snippet=f"Silk Road Hymns ({item.get('subtype', 'page')}) — Click Retrieve to load full text & attribution.",
                    sourceUrl=str(item.get("url", "")),
                    translationsAvailable=["Multilingual"],
                    copyrightStatus="Silk Road Hymns (author/publisher copyright listed on song page)",
                    license="Silk Road Hymns Attribution",
                    canImportLyrics=True,
                    matchScore=max(0.65, 0.86 - idx * 0.03),
                )
            )
        return (
            ProviderStatusInfo(
                providerId="silk_road",
                providerName="Silk Road Hymns",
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
                providerId="silk_road",
                providerName="Silk Road Hymns",
                status="offline",
                resultCount=0,
                latencyMs=elapsed,
                message=str(exc),
            ),
            [],
        )


async def extract_silk_road(client: httpx.AsyncClient, url_str: str) -> UniversalHymnResult | None:
    slug = urlparse(url_str).path.rstrip("/").split("/")[-1]
    if not slug:
        return None
    resp = await client.get(
        f"https://silkroadhymns.org/wp-json/wp/v2/pages?slug={quote(slug)}",
        headers={"User-Agent": USER_AGENT},
        timeout=REQUEST_TIMEOUT_SEC,
    )
    if resp.status_code != 200:
        return None
    pages = resp.json()
    if not pages or not pages[0].get("content", {}).get("rendered"):
        return None
    page = pages[0]
    title = html_lib.unescape(page.get("title", {}).get("rendered") or slug)
    body = BeautifulSoup(page["content"]["rendered"], "lxml").get_text("\n", strip=True)
    m = re.search(r"Lyrics\s*:?", body, re.I)
    meta = body[: m.start()].strip() if m else ""
    lyrics = body[m.end() :].strip() if m else body
    is_ar = bool(re.search(r"[\u0600-\u06FF]", lyrics))
    slides = split_text_to_slides(lyrics, is_arabic=is_ar)
    auth_m = re.search(r"(?:Composer|Lyricist|Publisher)[^:\n]*:\s*([^\n]+)", meta, re.I)

    return UniversalHymnResult(
        id=f"silkroad-{page.get('id')}",
        providerId="silk_road",
        providerName="Silk Road Hymns",
        title=title,
        language="bilingual" if is_ar else "en",
        snippet=lyrics[:180],
        sourceUrl=page.get("link") or url_str,
        translationsAvailable=["Multilingual"],
        copyrightStatus=meta[:220] or "Silk Road Hymns attribution on page",
        license="Silk Road Hymns Attribution",
        canImportLyrics=True,
        author=auth_m.group(1).strip() if auth_m else "Silk Road Hymns",
        slides=slides,
        matchScore=1.0,
    )
