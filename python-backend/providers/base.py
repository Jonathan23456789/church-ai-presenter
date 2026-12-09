from __future__ import annotations

import ipaddress
import re
import socket
from dataclasses import dataclass, field
from typing import Any, Literal
from urllib.parse import urlparse

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)
REQUEST_TIMEOUT_SEC = 7.5

ARABIC_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")

TOPIC_MAP: list[dict[str, Any]] = [
    {"keys": ["love", "محبة", "محبه", "حب", "الحب"], "ar": ["محبة", "حب"], "en": ["love", "charity"]},
    {"keys": ["hope", "رجاء", "أمل", "امل"], "ar": ["رجاء", "امل"], "en": ["hope", "trust"]},
    {
        "keys": ["forgiveness", "forgive", "غفران", "مغفرة", "مغفره", "توبة"],
        "ar": ["غفران", "مغفرة", "توبة"],
        "en": ["forgiveness", "mercy", "pardon"],
    },
    {
        "keys": ["salvation", "save", "خلاص", "فداء", "نجاة"],
        "ar": ["خلاص", "فداء"],
        "en": ["salvation", "redeemer", "saved"],
    },
    {
        "keys": ["cross", "صليب", "الصليب", "جلجثة"],
        "ar": ["صليب", "الصليب"],
        "en": ["cross", "calvary"],
        "cop": ["stavros", "cross"],
    },
    {"keys": ["jesus", "christ", "يسوع", "المسيح"], "ar": ["يسوع", "المسيح"], "en": ["jesus", "christ"]},
    {
        "keys": ["worship", "praise", "تسبيح", "عبادة", "عباده", "سجود", "تمجيد"],
        "ar": ["تسبيح", "عبادة", "سجود"],
        "en": ["worship", "praise", "adoration"],
    },
    {"keys": ["grace", "نعمة", "نعمه"], "ar": ["نعمة"], "en": ["grace"]},
    {"keys": ["peace", "سلام"], "ar": ["سلام"], "en": ["peace"]},
    {"keys": ["holy", "قدوس", "قداسة"], "ar": ["قدوس"], "en": ["holy"], "cop": ["agios", "holy"]},
]

PHONETIC_HINTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(lik|leek)\s+wahdak\b", re.I), "ليك وحدك"),
    (re.compile(r"\bwahdak\b", re.I), "وحدك"),
    (re.compile(r"\bya\s+rab\b", re.I), "يا رب"),
    (re.compile(r"\byasou|yasoa|yaso3\b", re.I), "يسوع"),
    (re.compile(r"\bsalib|saleeb\b", re.I), "صليب"),
    (re.compile(r"\bagios\b", re.I), "أجيوس قدوس"),
    (re.compile(r"\beporo\b", re.I), "إبؤرو يا ملك السلام"),
    (re.compile(r"\btishori|ti\s*shori\b", re.I), "تي شوري"),
    (re.compile(r"\bten\s*ou\s*osht\b", re.I), "تين أو أوشت"),
]


@dataclass
class ProviderStatusInfo:
    providerId: str
    providerName: str
    status: Literal["ok", "offline", "restricted", "error", "searching"]
    resultCount: int
    latencyMs: int
    message: str = ""


@dataclass
class UniversalHymnResult:
    id: str
    providerId: str
    providerName: str
    title: str
    language: Literal["ar", "cop", "en", "bilingual"]
    snippet: str
    sourceUrl: str
    translationsAvailable: list[str]
    copyrightStatus: str
    license: str
    canImportLyrics: bool
    matchScore: float
    title_ar: str = ""
    title_en: str = ""
    title_cop: str = ""
    author: str = ""
    composer: str = ""
    category: str = ""
    transliteration: str = ""
    localHymnId: int | None = None
    slides: list[dict[str, Any]] | None = None
    attachmentUrls: list[dict[str, str]] | None = None


@dataclass
class UniversalSearchResponse:
    query: str
    normalizedQuery: str
    expandedTerms: list[str]
    internetAvailable: bool
    fromCache: bool
    fallbackUsed: bool
    results: list[UniversalHymnResult] = field(default_factory=list)
    providers: list[ProviderStatusInfo] = field(default_factory=list)
    timestamp: str = ""


def normalize_arabic(text: str) -> str:
    if not text:
        return ""
    s = ARABIC_DIACRITICS_RE.sub("", text)
    s = (
        s.replace("أ", "ا")
        .replace("إ", "ا")
        .replace("آ", "ا")
        .replace("ى", "ي")
        .replace("ة", "ه")
        .replace("ؤ", "و")
        .replace("ئ", "ي")
    )
    s = re.sub(r"\s+", " ", s).strip().lower()
    return s


def clean_search_query(raw: str) -> str:
    s = re.sub(
        r"^(هات\s+ترنيمة\s+عن|هات\s+ترنيمة|هات\s+الترنيمة\s+اللي\s+فيها|هات\s+الترنيمة|دور\s+علي\s+ترنيمة|"
        r"دور\s+على\s+ترنيمة|ابحث\s+عن\s+ترنيمة\s+فيها\s+كلمة|ابحث\s+عن\s+ترنيمة|"
        r"ابحث\s+بكلمات|ترنيمة\s+عن|find\s+the\s+hymn\s+that\s+starts\s+with|"
        r"find\s+a\s+hymn\s+about|search\s+for\s+a\s+hymn\s+about|"
        r"search\s+for\s+a\s+hymn|find\s+hymn)\s*",
        "",
        raw or "",
        flags=re.I,
    )
    s = re.sub(r"^(عن|about)\s+", "", s, flags=re.I)
    s = re.sub(
        r"(باللغة القبطية|بالقبطي|بالعربي|بالإنجليزية|in coptic|in arabic|in english)$",
        "",
        s,
        flags=re.I,
    )
    s = re.sub(r"[؟?!.\"«»']", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def build_search_variants(raw_query: str) -> dict[str, Any]:
    want_coptic = bool(re.search(r"(قبط|coptic|قبطي|قبطية|قبطيه)", raw_query or "", re.I))
    cleaned = clean_search_query(raw_query) or (raw_query or "").strip()
    normalized = normalize_arabic(cleaned)
    variants: list[str] = [cleaned]

    if normalized and normalized not in variants:
        variants.append(normalized)
    if "ليك" in cleaned:
        variants.append(cleaned.replace("ليك", "لك"))
    if "لك " in cleaned:
        variants.append(cleaned.replace("لك ", "ليك "))
    if "اللي " in cleaned:
        variants.append(cleaned.replace("اللي ", "الذي "))
    if "علشان" in cleaned:
        variants.append(cleaned.replace("علشان", "لأجل"))
    if "يا رب" in cleaned:
        variants.append(cleaned.replace("يا رب", "يارب"))
    if "يارب" in cleaned:
        variants.append(cleaned.replace("يارب", "يا رب"))

    for pat, ar in PHONETIC_HINTS:
        if pat.search(cleaned) and ar not in variants:
            variants.append(ar)

    topic_terms: list[str] = []
    lower = cleaned.lower()
    for entry in TOPIC_MAP:
        if any(k in lower or normalize_arabic(k) in normalized for k in entry["keys"]):
            for t in entry["ar"] + entry["en"]:
                if t not in topic_terms:
                    topic_terms.append(t)
            if want_coptic and entry.get("cop"):
                for t in entry["cop"]:
                    if t not in topic_terms:
                        topic_terms.append(t)

    return {
        "cleaned": cleaned,
        "normalized": normalized,
        "variants": [v for v in dict.fromkeys(variants) if v],
        "topic_terms": topic_terms,
        "want_coptic": want_coptic,
    }


def split_text_to_slides(raw_text: str, is_arabic: bool = False) -> list[dict[str, Any]]:
    blocks = [b.strip() for b in re.split(r"\n{2,}", (raw_text or "").replace("\r\n", "\n")) if b.strip()]
    slides: list[dict[str, Any]] = []
    for idx, block in enumerate(blocks, start=1):
        lines = [ln.strip() for ln in block.split("\n") if ln.strip()]
        if not lines:
            continue
        first_lower = lines[0].lower()
        is_chorus = any(tag in first_lower for tag in ["قرار", "chorus", "refrain"])
        if is_chorus and len(lines) > 1 and len(lines[0]) < 24:
            body = "\n".join(lines[1:])
        else:
            body = "\n".join(lines)
        slides.append(
            {
                "slide_order": len(slides) + 1,
                "section_type": "chorus" if is_chorus else "verse",
                "label": ("القرار" if is_arabic else "Chorus")
                if is_chorus
                else (f"المقطع {idx}" if is_arabic else f"Verse {idx}"),
                "text_primary": body,
            }
        )
    return slides


def _is_ip_restricted(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def assert_safe_public_http_url(raw_url: str) -> str:
    parsed = urlparse((raw_url or "").strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http:// and https:// URLs are permitted")
    if parsed.username or parsed.password:
        raise ValueError("URLs with embedded credentials are not allowed")
    if parsed.port is not None and parsed.port not in (80, 443):
        raise ValueError("Only standard HTTP/HTTPS ports (80, 443) are allowed")
    host = (parsed.hostname or "").lower()
    if (
        not host
        or host == "localhost"
        or host.endswith(".local")
        or host.endswith(".internal")
        or host == "metadata.google.internal"
    ):
        raise ValueError("Access to local or internal hosts is blocked")

    try:
        ipaddress.ip_address(host)
        if _is_ip_restricted(host):
            raise ValueError("Access to private or loopback IP addresses is blocked")
        return parsed.geturl()
    except ValueError:
        pass

    infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    if not infos:
        raise ValueError("Unable to resolve target hostname")
    for info in infos:
        sockaddr = info[4]
        if sockaddr and _is_ip_restricted(sockaddr[0]):
            raise ValueError("Target hostname resolves to a restricted private or loopback IP")
    return parsed.geturl()
