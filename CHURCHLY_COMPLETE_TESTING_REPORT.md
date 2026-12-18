# Churchly — Complete Testing Report

**Date:** 2026-12-18  
**Environment:** Linux x86_64 (`Node.js v22.24.0`, `npm 10.9.9`, `Bun 1.4.5`, `Python 3.11.2`, `Playwright 1.66.0` + Chromium headless shell)  
**Target:** Full Churchly repository (`server.ts`, `server/`, `src/`, `python-backend/`, `scripts/`, Windows launch scripts)

---

## 1. Executive Summary

| Suite / Gate | Scope | Executed | Result | Evidence |
|---|---|---|---|---|
| **TypeScript Compile & Typecheck** | `npm run build` (`vite build`) + `npm run lint` (`tsc --noEmit`) | Yes | **PASS** | `0` compiler or bundle errors; `dist/` generated (`1.5 KB` HTML, `3.0 MB` main JS + `405 KB` `LiveStudioSection` chunk) |
| **Python Syntax Validation** | `python3 -m py_compile python-backend/*.py python-backend/providers/*.py` | Yes | **PASS** | Exit code `0` across FastAPI backend & providers |
| **Dependency Vulnerability Audit** | `bun audit` against `bun.lock` (313 packages) | Yes | **PASS** | `0` vulnerabilities found across 313 packages |
| **Node.js Unit, Integration & Self-Heal Suites** | 15 core/feature/self-heal/AI/benchmark test files | Yes | **PASS (127/127 + 211 benchmark sub-cases)** | Zero failures, zero skips across `core`, `db_self_heal_verification`, `qa_audit`, `security_audit`, `agent_v2`, `audio_search`, `expansion`, `media_center`, `transitions`, `live_studio`, `live_studio_upgrade`, `offline_acceptance`, `offline_translation`, `projector_sync`, `ai_system_comprehensive`, `arabic_benchmark_200` |
| **API Security, Fuzzing & HTTP/WS Load Suite** | `tests/api_security_load.test.ts` (6 security subtests + 250-req HTTP + 5-client WS benchmark) | Yes | **PASS (7/7)** | `0%` HTTP error rate at 25 concurrency (`45.7 req/s`, `p50 502.34ms`, `p95 1009.97ms`); WS broadcast `avg 0.95ms`, `p95 1.36ms` |
| **Playwright Chromium E2E — Responsive & Shell** | `tests/e2e_browser.spec.ts` (`TC-01`..`TC-06`, 5 viewports + `/present`, `/stage`, `/remote`) | Yes | **PASS (6/6)** | Zero horizontal overflow (`1920x1080`, `1366x768`, `768x1024`, `390x844`, `360x800`), zero console/page errors |
| **Playwright Chromium E2E — Full Functional Acceptance** | `tests/phase5_audit.spec.ts` (`F5-01`..`F5-08`) | Yes | **PASS (8/8)** | Projector sync, Bible search/present, Hymn CRUD + reload persist, Media folder CRUD, Planner `/stage` sync, Live Studio 8 tabs + SVG upload, Agent RBAC + local search, Settings & DB baseline |
| **Playwright Chromium — Accessibility, 1024x768 & Workflows** | `tests/e2e_a11y_responsive.spec.ts` (`A11Y-01`, `RESP-1024`, `E2E-BIBLE-PROJECTOR`, `E2E-PLANNER-CRUD`) | Yes | **PASS (4/4)** | `0` WCAG 2.1 AA critical violations across 9 routes/views (`Settings`, `Live Control`, `Presentations`, `Media & Planner`, `/stage`, `/remote` have `0` critical & `0` serious) |
| **SQLite Production Data Baseline & Hygiene** | `data/database/church_presenter.db` post-test audit | Yes | **PASS** | `66` Bible books, `62,202` verses (`SVD: 31,104`, `WEB: 31,098`), `22` hymns, `0` leftover test plans/hymns/folders/logos |

---

## 2. Architecture Discovered

- **Frontend (`src/`):** React 19 + TypeScript SPA built with Vite 6 and Tailwind CSS v4, featuring WebSocket state sync (`ws://.../ws?role=`), Web Workers (`nluWorker`, `translationWorker`), PDF/PPTX media rendering, and RTL/LTR (`ar`/`en`) i18n.
- **Primary Backend (`server.ts`, `server/`):** Express 4 + `ws` WebSocket server on port `3000`, backed by Node built-in `node:sqlite` (`DatabaseSync`) with WAL mode, FTS5 full-text indexes (`verses_fts`, `hymns_fts`), self-healing boot sequence, and optional Python maintenance subprocess integration (`scripts/verify_bible.py`, `scripts/package_zip.py`).
- **Secondary Python Microservice (`python-backend/`):** Optional FastAPI local NLU/search/AI router (`main.py`, `universal_search.py`, `intent_classifier.py`, `providers/`) validated syntactically via `py_compile`.
- **Standalone Browser Routes:** `/` (Operator Console), `/present` (Audience Projector Display), `/stage` (Musicians/Preacher Stage Monitor), `/remote` (Mobile QR Remote).

---

## 3. Detailed Test Execution Log (Final Run After All Fixes)

### 3.1 Node.js Automated Suites (`npx tsx --test --test-concurrency=1`)

| Batch | Test Files | Tests Passed | Failures | Key Assertions Verified |
|---|---|---:|---:|---|
| Batch 1 | `core.test.ts`, `db_self_heal_verification.test.ts`, `qa_audit.test.ts` | 27 | 0 | Arabic normalization, Egyptian slang Bible NLU, VerseVIEW `.db`/`.xml`/`.txt` import, SSRF guards, Gemini backoff queue, 7 real `server/db.ts` self-heal/forensic-backup/EBUSY scenarios, favorite filter, UTF-8 filename decode, transition delta |
| Batch 2 | `security_audit.test.ts`, `agent_v2.test.ts`, `audio_search.test.ts`, `expansion.test.ts`, `media_center.test.ts`, `transitions.test.ts` | 58 (+1 suite) | 0 | SVG XSS & zip-bomb caps, Agent V2 confirmation gates & secret redaction, audio cue search, Members/Attendance/Announcements/Calendar/Templates CRUD, Media Center folders/playlists/PPTX asset confinement, all 20 slide transitions |
| Batch 3 | `live_studio.test.ts`, `live_studio_upgrade.test.ts`, `offline_acceptance.test.ts`, `offline_translation.test.ts`, `projector_sync.test.ts` | 35 | 0 | Live Studio scenes/mixer/destinations/permissions/recordings/multiview, strict offline local AI policy, offline Arabic↔English translator, Preview-to-Live & Freeze mode & playlist cue sync |
| Batch 4 | `ai_system_comprehensive.test.ts`, `api_security_load.test.ts` | 13 | 0 | Local AI registry, model CRUD, security headers, malformed JSON `400`, path traversal `404` on `/api/*`, spoofed PNG `400`, sanitized SVG XSS, Mobile Remote WS `4001`, WS role command RBAC, zero leaked temp recordings, 250-req HTTP & 5-client WS benchmark |
| Batch 5 | `arabic_benchmark_200.test.ts` | 1 (211 cases) | 0 | `100.0%` intent accuracy, `100.0%` entity accuracy, `0.0%` false-positive rate (`avg 6.154ms`, `p95 19.219ms`) |

### 3.2 Real Chromium Browser E2E & Accessibility Suites (`npx playwright test`)

- **`tests/e2e_a11y_responsive.spec.ts` (4/4 PASS):**
  - `A11Y-01`: Scanned 7 workspace views + `/stage` + `/remote` using `@axe-core/playwright` (`wcag2a`, `wcag2aa`). Result: **`0` critical violations** across all 9 targets; `0` serious violations on 6/9 targets (`Live Control`, `Presentations`, `Media & Planner`, `Settings`, `/stage`, `/remote`); minor secondary-label contrast items flagged for cosmetic follow-up on `Bible & Hymns (1)`, `AI Assistant (1)`, `Live Studio (6)`.
  - `RESP-1024`: Verified `1024x768` zero horizontal overflow (`<= 2px`), `Ctrl+K` Global Search open + `Escape` close, Navigation Timing (`TTFB: 6ms`, `DCL: 933ms`, `Load: 936ms`, `FCP: 1136ms`).
  - `E2E-BIBLE-PROJECTOR`: Searched `يوحنا 3:16` in Bible Library, clicked `عرض الآيات المحددة`, verified `/present` projector updated live to display `يوحنا 3:16 · SVD` with diacritized SVD verse text.
  - `E2E-PLANNER-CRUD`: Created uniquely named service plan via UI, verified persistence across `page.reload()`, and cleaned up via `DELETE /api/service-plans/:id`.
- **`tests/e2e_browser.spec.ts` (6/6 PASS):**
  - Verified desktop (`1920x1080`), laptop (`1366x768`), tablet (`768x1024`), mobile (`390x844`), and compact mobile (`360x800`) viewports, plus `/present`, `/stage`, `/remote` routes, zero console errors, zero uncaught page errors, zero 5xx API responses.
- **`tests/phase5_audit.spec.ts` (8/8 PASS):**
  - Verified `F5-01`..`F5-08` end-to-end interactions without conditional skips, ending with `Settings` & database baseline verification (`66` books, `62,202` verses, `22` hymns).

---

## 4. Non-Executed / Hardware-Dependent Gates (Recorded Honestly)

| Item | Status | Reason |
|---|---|---|
| Physical multi-monitor HDMI/extended projector output | **NEEDS MANUAL ACCEPTANCE** | Headless Linux container has no physical secondary monitor hardware (API/browser multi-window sync tested via Chromium contexts) |
| Physical webcam/microphone capture & RTMP live broadcast stream | **NEEDS MANUAL ACCEPTANCE** | No physical capture hardware or external RTMP ingest server attached |
| Real cloud LLM latency (`GEMINI_API_KEY`, OpenAI, Anthropic) & Ollama loopback binary | **NOT TESTED** | Offline-first CI/sandbox has no live external API secrets or `ollama` daemon installed |
| Windows `.bat` execution (`install.bat`, `start.bat`, `backup.bat`) on Windows OS | **NEEDS MANUAL ACCEPTANCE** | Host environment is Linux; `start.bat` syntax defect was fixed statically by adding `start:win` in `package.json`, pending physical Windows verification |
| External CLI scanners (`semgrep`, `trivy`, `k6`, `lighthouse`, `OWASP ZAP`) | **BLOCKED (Tool Missing)** | Binaries not installed in environment; covered via native `bun audit`, targeted security & fuzz test suite, Node HTTP/WS load benchmark, Chromium Performance API, and `@axe-core/playwright` |
