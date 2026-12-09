from __future__ import annotations

import hashlib
import re
import time
from typing import Any

import httpx
from bs4 import BeautifulSoup

from .base import USER_AGENT, ProviderStatusInfo, UniversalHymnResult, normalize_arabic

_NFGM_CACHE: dict[str, Any] = {"fetched_at": 0.0, "items": []}


async def search_nfgm(
    client: httpx.AsyncClient, variants: list[str]
) -> tuple[ProviderStatusInfo, list[UniversalHymnResult]]:
    started = time.perf_counter()
    try:
        if not _NFGM_CACHE["items"] or (time.time() - _NFGM_CACHE["fetched_at"] > 3600):
            resp = await client.get(
                "https://nfgm.org/tongues-of-songs",
                headers={"User-Agent": USER_AGENT},
                timeout=8.5,
            )
            if resp.status_code >= 400:
                elapsed = int((time.perf_counter() - started) * 1000)
                return (
                    ProviderStatusInfo(
                        providerId="nfgm_tongues",
                        providerName="NFGM Tongues of Songs",
                        status="error",
                        resultCount=0,
                        latencyMs=elapsed,
                        message=f"HTTP {resp.status_code}",
                    ),
                    [],
                )
            soup = BeautifulSoup(resp.text, "lxml")
            items = []
            for card in soup.select("div.accrodion"):
                h4 = card.select_one("h4")
                if not h4:
                    continue
                heading = h4.get_text(" ", strip=True)
                parts = [p.strip() for p in heading.split("-", 1)]
                translit = parts[0] if len(parts) > 1 else ""
                ar_title = parts[1] if len(parts) > 1 else heading
                lang_el = card.select_one(".help-them__text")
                langs = lang_el.get_text(" ", strip=True) if lang_el else "Arabic & Transliteration"
                pdf_a = card.select_one("a[href*='.pdf'], a[href*='type=pdf']")
                pptx_a = card.select_one("a[href*='.pptx']")
                items.append(
                    {
                        "title": heading,
                        "translit": translit,
                        "ar_title": ar_title,
                        "langs": langs,
                        "pdf_url": f"https://nfgm.org/{pdf_a['href']}" if pdf_a and pdf_a.get("href") else "",
                        "pptx_url": f"https://nfgm.org/{pptx_a['href']}" if pptx_a and pptx_a.get("href") else "",
                    }
                )
            _NFGM_CACHE["items"] = items
            _NFGM_CACHE["fetched_at"] = time.time()

        norm_variants = [normalize_arabic(v) for v in variants if len(normalize_arabic(v)) >= 2]
        hits: list[UniversalHymnResult] = []
        for item in _NFGM_CACHE["items"]:
            hay = normalize_arabic(f"{item['title']} {item['ar_title']} {item['translit']}")
            if any(nv in hay for nv in norm_variants):
                attachments = []
                if item["pdf_url"]:
                    attachments.append({"label": "PDF Sheet", "url": item["pdf_url"]})
                if item["pptx_url"]:
                    attachments.append({"label": "PowerPoint (.pptx)", "url": item["pptx_url"]})
                h_id = hashlib.md5(item["title"].encode("utf-8")).hexdigest()[:10]
                has_ar = bool(re.search(r"[\u0600-\u06FF]", item["title"]))
                hits.append(
                    UniversalHymnResult(
                        id=f"nfgm-{h_id}",
                        providerId="nfgm_tongues",
                        providerName="NFGM Tongues of Songs",
                        title=item["ar_title"] or item["title"],
                        title_ar=item["ar_title"] if re.search(r"[\u0600-\u06FF]", item["ar_title"]) else "",
                        transliteration=item["translit"],
                        language="bilingual" if has_ar else "en",
                        snippet=f"{item['langs']}{' · ' + item['translit'] if item['translit'] else ''}",
                        sourceUrl="https://nfgm.org/tongues-of-songs",
                        translationsAvailable=[x.strip() for x in re.split(r",|and", item["langs"], flags=re.I) if x.strip()],
                        copyrightStatus="NFGM Tongues of Songs (downloadable PDF/PPTX resources on official site)",
                        license="NFGM Resource Catalog",
                        canImportLyrics=False,
                        attachmentUrls=attachments,
                        matchScore=0.85,
                    )
                )
                if len(hits) >= 8:
                    break

        elapsed = int((time.perf_counter() - started) * 1000)
        return (
            ProviderStatusInfo(
                providerId="nfgm_tongues",
                providerName="NFGM Tongues of Songs",
                status="ok",
                resultCount=len(hits),
                latencyMs=elapsed,
                message=f"Indexed {len(_NFGM_CACHE['items'])} Tongues of Songs entries",
            ),
            hits,
        )
    except Exception as exc:
        elapsed = int((time.perf_counter() - started) * 1000)
        return (
            ProviderStatusInfo(
                providerId="nfgm_tongues",
                providerName="NFGM Tongues of Songs",
                status="offline",
                resultCount=0,
                latencyMs=elapsed,
                message=str(exc),
            ),
            [],
        )
