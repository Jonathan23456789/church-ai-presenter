# Churchly

**Created and developed by Jonathan.**  
**© 2026 Jonathan. All Rights Reserved.**

Production-ready multilingual church presentation system for evangelical churches (Egypt / Arabic & English), featuring:

- **Complete 66-Book Holy Bible (Offline SQLite)**:
  - Arabic Smith & Van Dyck (SVD) — 66 books, 1,189 chapters, 31,104 verses (Public Domain)
  - English World English Bible (WEB) — 66 books, 1,189 chapters, 31,098 verses (Public Domain)
  - Normalized Arabic search (ignores diacritics/tashkeel and Alef/Taa-Marbuta variations) + SQLite FTS5
- **Multilingual Hymn Library & VerseVIEW / Tasbeehna Importer**:
  - Built-in Public Domain Arabic, Coptic, and English hymns ready offline out of the box
  - Full VerseVIEW / Tasbeehna importer supporting `.db`, `.sqlite`, `.vvsong`, `.xml`, `.json`, `.csv`, `.txt`, and `.zip`
  - Preserves original Arabic lyrics, English titles/transliterations, copyright/attribution metadata, detects exact duplicates while keeping distinct hymn variants, and supports manual slide-division editing
- **Context-Aware AI Voice Assistant**:
  - Understands Egyptian Arabic (`ar-EG`), Modern Standard Arabic, and English
  - Distinguishes **Preaching**, **Bible Reference**, **Hymn Request**, **Direct Commands**, **General Speech**, and **Uncertain** utterances
  - Supports searching hymns by title or lyric phrase (`"ابحث عن ترنيمة فيها كلمة يسوع"`) and jumping to specific stanzas (`"اعرض المقطع الثاني"`)
  - Never interrupts sermons automatically (Auto-display is OFF by default; suggestions wait for operator confirmation)
  - Hybrid Gemini AI + Offline Local Intent Engine (`python-backend/` also includes `faster-whisper` + `silero-vad` for local GPU/CPU audio processing)
- **Universal Hymn Finder — محرك البحث الشامل عن الترانيم**:
  - Searches **local SQLite / VerseVIEW DB** alongside permitted public online archives: **St-Takla.org**, **Hymnal.net**, **Tasbeha.org**, **NFGM Tongues of Songs** (with PDF/PPTX links), **Silk Road Hymns** (WP REST API), plus **user-provided URL extraction** (with SSRF guard) and **manual/file fallback**
  - Understands Arabic spelling variations (`ليك`/`لك`, `يا رب`/`يارب`), topic queries (`love`, `forgiveness`, `cross`, `salvation`), phonetic transliteration, and voice commands (`"هات ترنيمة ليك وحدك"`, `"اعرض النتيجة الأولى"`, `"احفظ الترنيمة في مكتبتي"`)
  - Includes a modular Python FastAPI backend (`python-backend/providers/` + `/ws/hymn-search`) and TypeScript Express/WebSocket runtime
- **Projector Display (`/present`) & Mobile Remote Control (`/remote`)**:
  - Real-time WebSocket synchronization across operator console, second-monitor projector, and phones on the same Wi-Fi network
  - QR code + 6-digit secure pairing code, Emergency Stop, Black/Blank screen modes

## Importing VerseVIEW / Tasbeehna Hymn Databases

1. **In the Web UI**: Open **Hymn Library -> Import VerseVIEW / Files**, choose your `.db`, `.sqlite`, `.xml`, `.json`, `.csv`, `.txt`, or `.zip` file, and view the detailed import report (parsed count, imported count, variants preserved, exact duplicates skipped, and errors).
2. **Via CLI (Offline Script)**:
   ```bash
   python3 scripts/import_verseview.py path/to/verseview_songs.db
   ```

## Windows 10 / 11 Installation

1. Install **Node.js 22 LTS** from [nodejs.org](https://nodejs.org/).
2. Extract `church-ai-presenter.zip`.
3. Double-click `install.bat` (installs dependencies, builds UI, verifies the 66-book Bible SQLite database).
4. Double-click `start.bat` to open `http://localhost:3000`.
5. (Optional) To run the local `faster-whisper` + `silero-vad` Python microphone engine:
   ```bat
   cd python-backend
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn main:app --host 0.0.0.0 --port 8000
   ```
6. Run `backup.bat` anytime to save a timestamped SQLite database backup in `data\backups\`.
