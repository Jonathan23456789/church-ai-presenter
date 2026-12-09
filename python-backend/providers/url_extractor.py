from __future__ import annotations

import hashlib
import re
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from .base import USER_AGENT, UniversalHymnResult, assert_safe_public_http_url, split_text_to_slides
from .hymnal_net import extract_hymnal_net
from .silk_road import extract_silk_road
from .st_takla import extract_st_takla
from .tasbeha_org import extract_tasbeha_org


async def extract_hymn_from_url(raw_url: str, provider_hint: str = "") -> UniversalHymnResult:
    safe_url = assert_safe_public_http_url(raw_url)
    host = (urlparse(safe_url).hostname or "").lower()

    async with httpx.AsyncClient(follow_redirects=True) as client:
        if "silkroadhymns.org" in host or provider_hint == "silk_road":
            extracted = await extract_silk_road(client, safe_url)
            if extracted:
                return extracted

        resp = await client.get(
            safe_url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept-Language": "ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7",
            },
            timeout=9.0,
        )
        if resp.status_code >= 400:
            raise ValueError(
                f"Source website returned HTTP {resp.status_code} and did not permit automated extraction"
            )

        if "hymnal.net" in host or provider_hint == "hymnal_net":
            return extract_hymnal_net(resp.text, safe_url)
        if "st-takla.org" in host or provider_hint == "st_takla":
            return extract_st_takla(resp.text, safe_url)
        if "tasbeha.org" in host or provider_hint == "tasbeha_org":
            return extract_tasbeha_org(resp.text, safe_url)

        soup = BeautifulSoup(resp.text, "lxml")
        for tag in soup(["script", "style", "nav", "footer", "header"]):
            tag.decompose()
        h1 = soup.select_one("h1")
        title = (
            (h1.get_text(" ", strip=True) if h1 else (soup.title.get_text(" ", strip=True) if soup.title else ""))
            .split("|")[0]
            .strip()
            or host
        )
        container = soup.select_one("article") or soup.select_one("main") or soup.body or soup
        body_text = container.get_text("\n", strip=True)
        is_ar = bool(re.search(r"[\u0600-\u06FF]", body_text))
        slides = split_text_to_slides(body_text, is_arabic=is_ar)[:24]
        if not slides:
            raise ValueError("No readable lyrics could be extracted from the provided URL")

        h_id = hashlib.md5(safe_url.encode("utf-8")).hexdigest()[:10]
        return UniversalHymnResult(
            id=f"url-{h_id}",
            providerId="user_url",
            providerName=host,
            title=title,
            title_ar=title if is_ar else "",
            title_en="" if is_ar else title,
            language="ar" if is_ar else "en",
            snippet=str(slides[0]["text_primary"])[:180],
            sourceUrl=safe_url,
            translationsAvailable=["Arabic"] if is_ar else ["English"],
            copyrightStatus=f"Extracted from {host} (verify permissions before redistribution)",
            license="User-Provided URL",
            canImportLyrics=True,
            slides=slides,
            matchScore=1.0,
        )
