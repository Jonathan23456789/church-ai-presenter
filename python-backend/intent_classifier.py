import re
from dataclasses import dataclass
from typing import Optional


ARABIC_DIACRITICS = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED]")


def normalize_arabic(text: str) -> str:
    s = ARABIC_DIACRITICS.sub("", text or "")
    s = re.sub(r"[ٱأإآ]", "ا", s).replace("ى", "ي").replace("ة", "ه")
    return re.sub(r"\s+", " ", s).strip().lower()


@dataclass
class IntentResult:
    intent: str
    command: str
    confidence: float
    reason: str


def classify_utterance_local(transcript: str) -> IntentResult:
    norm = normalize_arabic(transcript)
    if not norm or len(norm) < 2:
        return IntentResult("UNCERTAIN", "NONE", 0.2, "Utterance too short.")

    if any(k in norm for k in ("الايه التاليه", "التالي", "next slide", "next verse")):
        return IntentResult("DIRECT_COMMAND", "NEXT_SLIDE", 0.94, "Next slide command.")
    if any(k in norm for k in ("الايه السابقه", "ارجع للايه السابقه", "previous slide", "previous verse")):
        return IntentResult("DIRECT_COMMAND", "PREV_SLIDE", 0.94, "Previous slide command.")
    if any(k in norm for k in ("شاشه سودا", "black screen")):
        return IntentResult("DIRECT_COMMAND", "BLACK_SCREEN", 0.95, "Black screen command.")
    if any(k in norm for k in ("ترنيمه", "نرنم", "نصلي بترنيمه", "sing", "hymn")):
        return IntentResult("HYMN_REQUEST", "OPEN_HYMN", 0.87, "Hymn request detected.")
    if any(k in norm for k in ("افتحوا", "نفتح", "انجيل", "اصحاح", "مزمور", "turn to", "chapter")):
        return IntentResult("BIBLE_REFERENCE", "SHOW_VERSE", 0.9, "Explicit Bible reference request.")
    if any(k in norm for k in ("لان ", "هكذا ", "المسيح ", "الايمان ", "كما يقول الكتاب")):
        return IntentResult("PREACHING", "NONE", 0.88, "Preaching speech; screen held safely.")
    return IntentResult("GENERAL_SPEECH", "NONE", 0.75, "General speech; no action required.")
