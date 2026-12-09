from __future__ import annotations

import hashlib
import re
import time
from urllib.parse import quote

import httpx
from bs4 import BeautifulSoup

from .base import REQUEST_TIMEOUT_SEC, USER_AGENT, ProviderStatusInfo, UniversalHymnResult


async def search_st_takla(
    client: httpx.AsyncClient, query: str
) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
    started = time.perf_counter()
    url = f"https://st-takla.org/songs-lyrics/search?q={quote(query)}"
    try:
        resp = await client.get(
            url,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "ar-EG,ar;q=0.9,en;q=0.7"},
            timeout=REQUEST_TIMEOUT_SEC,
        )
        elapsed = int((time.perf_counter() - started) * 1000)
        if resp.status_code >= 400:
            return (
                ProviderStatusInfo(
                    providerId="st_takla",
                    providerName="St-Takla.org (Arabic / Coptic)",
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
        for a in soup.select("a[href^='/lyrics/ar/songs/']"):
            href = a.get("href", "")
            if not href or href in seen or "/subject/" in href:
                continue
            seen.add(href)
            raw_text = re.sub(r"^\d+\s+", "", a.get_text(" ", strip=True)).strip()
            if not raw_text:
                continue
            parts = [p.strip() for p in re.split(r"\s*·\s*|\n", raw_text) if p.strip()]
            title = parts[0] if parts else raw_text[:60]
            snippet = " · ".join(parts[1:]) if len(parts) > 1 else raw_text
            is_ar = bool(re.search(r"[\u0600-\u06FF]", f"{title} {snippet}"))
            h_id = hashlib.md5(href.encode("utf-8")).hexdigest()[:10]

            results.append(
                UniversalHymnResult(
                    id=f"sttakla-{h_id}",
                    providerId="st_takla",
                    providerName="St-Takla.org (Taranim Archive)",
                    title=title,
                    title_ar=title if is_ar else "",
                    title_en="" if is_ar else title,
                    language="ar" if is_ar else "en",
                    snippet=snippet[:200],
                    sourceUrl=f"https://st-takla.org{href}",
                    translationsAvailable=["Arabic"] if is_ar else ["English"],
                    copyrightStatus="St-Takla.org public hymn lyrics (verify worship/church usage rights)",
                    license="St-Takla.org Reference",
                    canImportLyrics=True,
                    matchScore=max(0.65, 0.92 - len(results) * 0.03),
                )
            )
            if len(results) >= 10:
                break

        return (
            ProviderStatusInfo(
                providerId="st_takla",
                providerName="St-Takla.org (Arabic / Coptic)",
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
                providerId="st_takla",
                providerName="St-Takla.org (Arabic / Coptic)",
                status="offline",
                resultCount=0,
                latencyMs=elapsed,
                message=str(exc),
            ),
            [],
        )


def extract_st_takla(html: str, url_str: str) -> UniversalHymnResult:
    soup = BeautifulSoup(html, "lxml")
    title_el = soup.select_one("strong.sc-title-full") or soup.select_one("h1") or soup.select_one("title")
    title = (title_el.get_text(" ", strip=True) if title_el else "").split("|")[0].strip()
    title = re.sub(r"^كلمات\s+ترنيمة\s+", "", title).strip() or "ترنيمة من موقع الأنبا تكلا"

    slides = []
    for idx, p in enumerate(soup.select("p.sh-slide"), start=1):
        tag_el = p.select_one(".sh-slide-tag")
        num_el = p.select_one(".sh-slide-num")
        lines = [ln.get_text(" ", strip=True) for ln in p.select(".sh-line") if ln.get_text(strip=True)]
        body = "\n".join(lines).strip()
        if not body:
            continue
        tag = tag_el.get_text(strip=True) if tag_el else ""
        is_chorus = bool(re.search(r"قرار|chorus", tag, re.I))
        num_txt = num_el.get_text(strip=True) if num_el else ""
        slides.append(
            {
                "slide_order": len(slides) + 1,
                "section_type": "chorus" if is_chorus else "verse",
                "label": "القرار" if is_chorus else (f"العدد {num_txt}" if num_txt else f"المقطع {idx}"),
                "text_primary": body,
            }
        )

    if not slides:
        raise ValueError("Could not extract stanza slides from St-Takla page")

    is_ar = bool(re.search(r"[\u0600-\u06FF]", " ".join(s["text_primary"] for s in slides)))
    h_id = hashlib.md5(url_str.encode("utf-8")).hexdigest()[:10]
    return UniversalHymnResult(
        id=f"sttakla-{h_id}",
        providerId="st_takla",
        providerName="St-Takla.org (Taranim Archive)",
        title=title,
        title_ar=title if is_ar else "",
        title_en="" if is_ar else title,
        language="ar" if is_ar else "en",
        snippet=slides[0]["text_primary"][:180],
        sourceUrl=url_str,
        translationsAvailable=["Arabic"] if is_ar else ["English"],
        copyrightStatus="Retrieved from St-Takla.org public lyrics archive",
        license="St-Takla.org Archive",
        canImportLyrics=True,
        slides=slides,
        matchScore=1.0,
    )
