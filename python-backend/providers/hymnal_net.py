from __future__ import annotations

import hashlib
import json
import re
import time
from urllib.parse import quote

import httpx
from bs4 import BeautifulSoup

from .base import REQUEST_TIMEOUT_SEC, USER_AGENT, ProviderStatusInfo, UniversalHymnResult, split_text_to_slides


async def search_hymnal_net(
    client: httpx.AsyncClient, query: str
) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
    started = time.perf_counter()
    url = f"https://www.hymnal.net/en/search/all/all/{quote(query)}"
    try:
        resp = await client.get(
            url,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"},
            timeout=REQUEST_TIMEOUT_SEC,
        )
        elapsed = int((time.perf_counter() - started) * 1000)
        if resp.status_code >= 400:
            return (
                ProviderStatusInfo(
                    providerId="hymnal_net",
                    providerName="Hymnal.net",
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
        for a in soup.select("a[href^='/en/hymn/']"):
            href = a.get("href", "")
            if not href or href in seen:
                continue
            seen.add(href)
            parts = [ln.strip() for ln in a.get_text("\n", strip=True).split("\n") if ln.strip()]
            title = next(
                (p for p in parts if not re.match(r"^(Hymns?|NS)\s*\d+", p, re.I) and "·" not in p),
                parts[0] if parts else href,
            )
            snippet = " — ".join(parts[1:])[:200] if len(parts) > 1 else title
            h_id = hashlib.md5(href.encode("utf-8")).hexdigest()[:10]
            results.append(
                UniversalHymnResult(
                    id=f"hymnalnet-{h_id}",
                    providerId="hymnal_net",
                    providerName="Hymnal.net",
                    title=title,
                    title_en=title,
                    language="en",
                    snippet=snippet,
                    sourceUrl=f"https://www.hymnal.net{href}",
                    translationsAvailable=["English", "Multilingual alternates on page"],
                    copyrightStatus="Hymnal.net (check hymn copyright metadata on page)",
                    license="Hymnal.net Listing",
                    canImportLyrics=True,
                    matchScore=max(0.65, 0.91 - len(results) * 0.03),
                )
            )
            if len(results) >= 10:
                break

        return (
            ProviderStatusInfo(
                providerId="hymnal_net",
                providerName="Hymnal.net",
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
                providerId="hymnal_net",
                providerName="Hymnal.net",
                status="offline",
                resultCount=0,
                latencyMs=elapsed,
                message=str(exc),
            ),
            [],
        )


def extract_hymnal_net(html: str, url_str: str) -> UniversalHymnResult:
    soup = BeautifulSoup(html, "lxml")
    title = (soup.title.get_text(strip=True) if soup.title else "").split("|")[0].strip()
    lyrics_text = ""
    author = ""

    for script in soup.select("script[type='application/ld+json']"):
        try:
            data = json.loads(script.string or "{}")
            if isinstance(data, dict) and isinstance(data.get("lyrics"), dict) and data["lyrics"].get("text"):
                lyrics_text = str(data["lyrics"]["text"]).strip()
                if data.get("name"):
                    title = str(data["name"]).strip()
                auth = data.get("author")
                if isinstance(auth, str):
                    author = auth
                elif isinstance(auth, dict):
                    author = str(auth.get("name", ""))
                break
        except Exception:
            continue

    if not lyrics_text:
        raise ValueError("Could not find permitted lyrics text on Hymnal.net page")

    translations = [
        el.get("hreflang")
        for el in soup.select("link[rel='alternate'][hreflang]")
        if el.get("hreflang")
    ]
    slides = split_text_to_slides(lyrics_text, is_arabic=False)
    h_id = hashlib.md5(url_str.encode("utf-8")).hexdigest()[:10]
    return UniversalHymnResult(
        id=f"hymnalnet-{h_id}",
        providerId="hymnal_net",
        providerName="Hymnal.net",
        title=title or "Hymnal.net Hymn",
        title_en=title or "Hymnal.net Hymn",
        language="en",
        snippet=lyrics_text[:180],
        sourceUrl=url_str,
        translationsAvailable=translations or ["English"],
        copyrightStatus="Retrieved from Hymnal.net public hymn page (verify license for public projection)",
        license="Hymnal.net Source",
        canImportLyrics=True,
        author=author or "Hymnal.net Archive",
        slides=slides,
        matchScore=1.0,
    )
