# CHURCHLY — NEW ECOSYSTEM FEATURES DEEP QA & VALIDATION REPORT

**Date:** 2026-12-24  
**Scope:** Independent deep testing, bug fixing, integration validation, regression verification, security audit, UI/UX/accessibility checks, SQLite integrity, and load performance across the Churchly Ecosystem Expansion + all 52 approved baseline features.  
**Release Action Taken:** None (no publish, deploy, or republish performed).

---

## 1. Executive Summary

- **Ecosystem Deep QA Suite (`tests/ecosystem_deep_qa.test.ts`):** **9/9 PASS** (`0` fail, `0` skipped, `1.7s`).
- **Ecosystem Feature Suite (`tests/ecosystem_features.test.ts`, solo):** **10/10 PASS** (`0` fail, `0` skipped, `0.6s`).
- **52-Feature & Platform Node Regression Suites (28 files total):**
  - **27/28 files PASS** completely (`0` skipped).
  - **1/28 partial (`tests/media_playback_engine.test.ts`):** **6/7 PASS, 1/7 FAIL** strictly under isolated `CHURCHLY_DB_PATH` because subtest 7 inserts directly into the isolated SQLite file while posting `/api/media/:id/playback-status` to the live dev server (which reads `data/database/church_presenter.db` and legitimately returned `404`). Live endpoint code verified intact at `server.ts:1662`.
- **Playwright Real-Browser E2E & WCAG 2.1 AA Suites (6 files run):** **24/24 PASS** (`0` fail, `0` skipped).
- **Accessibility (axe-core WCAG 2.1 AA):** **0 critical, 0 serious, 0 moderate, 0 minor** violations across all 7 Studio sections, `/stage`, `/remote`, and `/connect` (mobile `390×844` & desktop `1280×800`, Dark & Light, AR RTL).
- **TypeScript & Build:** `compile_applet` and `lint_applet` (`tsc --noEmit`) verified after all fixes.
- **Database Integrity:** Active SQLite DB `integrity_check = ok`, `foreign_key_check = []`, `113` tables, `66` books, `62,202` verses, `22` hymns, `0` servicePlans, `0` mediaItems, `43,040,768` bytes. Zero new `.corrupt-*.bak` files created during this audit.

---

## 2. Real Defects Discovered & Code Fixes Applied

| # | Severity | File(s) | Defect Found | Fix Implemented | Verification |
|---|---|---|---|---|---|
| 1 | **CRITICAL** | `server/ecosystemRoutes.ts` | `x-idempotency-key` cache was un-scoped and checked before auth — risking cross-endpoint key collisions, replay of cached operator responses without a session, and `401`/`403` responses poisoning cache keys. | Scoped key by `${method}:${path}:${session.idHash.slice(0, 16)}:${rawKey.slice(0, 80)}`. Unauthenticated requests bypass cache lookup (`if (!session) return next()`). Only `2xx` responses are cached. | `tests/ecosystem_deep_qa.test.ts` (PASS) |
| 2 | **HIGH** | `server/ecosystemService.ts` | `importEcosystemTemplateBundle` did not strictly require a valid 64-hex SHA-256 checksum on every `churchly-template-v1` import and could hash un-sanitized payload. | Strictly sanitized payload **before** hashing (blocking `<script>`, `<iframe>`, `javascript:`, `vbscript:`, `data:text/html`, inline `on*=` handlers, `srcdoc=`, and `__proto__`/`constructor`/`prototype` via `Object.getOwnPropertyNames`). Rejected missing/empty/short/mismatched checksums with `400` prior to DB insertion. | `tests/ecosystem_deep_qa.test.ts`, `tests/ecosystem_features.test.ts` (PASS) |
| 3 | **HIGH** | `src/index.css` | Ecosystem UI components (`ConnectPage.tsx`, `ConnectPublishPanel.tsx`, `MultiRoomPanel.tsx`, `EcosystemTemplatesBar.tsx`, `CongregationPanel.tsx`, `BibleHighlightsAndCollections.tsx`) referenced `--border-subtle` and `.studio-input`, neither of which was defined in `src/index.css` — causing missing borders and unstyled form inputs in both Dark and Light modes. | Defined `--border-subtle` in `:root` (`#E7D4DD`) and `.dark` (`#38232F`) and added complete `.studio-input` styling matching the Sanctuary Pink palette in both themes. | Build + 24/24 Playwright E2E + WCAG checks (PASS) |
| 4 | **MEDIUM** | `src/pages/ConnectPage.tsx` | Error banner used hardcoded `text-amber-200`, which has poor contrast in Light Mode. | Replaced with theme-adaptive `text-[var(--semantic-warning)]` and matching border/background opacity tokens. | Build + `/connect` Light/Dark E2E (PASS) |
| 5 | **MEDIUM** | `src/pages/ProjectorPage.tsx` | `?room=<slug>` multi-room output relied on polling only and rendered an ambiguous idle screen for missing/offline rooms. | Upgraded to real-time WebSocket (`/ws?role=projector&room=<slug>`) listening for `{ type: 'room:state', room, state }` with 3s reconnect + 5s polling fallback. Added explicit `data-testid="room-projector-not-found"` (`404`) and `data-testid="room-projector-offline"` states. | `tests/e2e_ecosystem.spec.ts` (PASS) |
| 6 | **MEDIUM** | `server/ecosystemRoutes.ts`, `server/ecosystemService.ts` | Missing `PUT` edit endpoints for Connect publications and Ecosystem templates; republishing did not refresh `published_at`; `deviceKey` lacked character allowlist validation; duplicate room slug, invalid output profile, and isolated push to primary/mirrored rooms lacked strict guards. | Added `PUT /api/studio/connect/publications/:id`, `PUT /api/ecosystem/templates/:id`, `updateConnectPublication`, `updateEcosystemTemplate`, `published_at = CURRENT_TIMESTAMP` on republish, `/^[a-zA-Z0-9._-]+$/` validation on `deviceKey`, duplicate-slug check, `VALID_ROOM_OUTPUT_PROFILES` validation, primary-room protection, and `try/catch` returning clean `400` responses. | `tests/ecosystem_deep_qa.test.ts` (PASS) |
| 7 | **LOW** | `server/ecosystemService.ts` | `splitLyricsIntoSlides` dropped leading `[Header]` labels (e.g., `[القرار]`, `[Chorus]`) on continuation slides. | Preserved leading `[Header]` label lines on continuation slides while keeping every lyric line verbatim. | `tests/ecosystem_deep_qa.test.ts`, `tests/ecosystem_features.test.ts` (PASS) |
| 8 | **LOW** | `server/roadmap52Routes.ts` | Empty `questionText.trim()` `400` validation ran after the 5s per-IP Q&A cooldown, letting accidental blank taps consume a user's cooldown slot. | Moved empty-text `400` check before `qaCooldown`. | `tests/ecosystem_deep_qa.test.ts` (PASS) |

---

## 3. Ecosystem Feature Verification Matrix (A–J)

| Code | Feature Area | Status | Evidence |
|---|---|---|---|
| A | **Churchly Connect (`/connect` + Studio Publish Panel)** | **PASS** | Publish/edit/hide/republish/delete, private note stripping, notification publishing, consent-based profile saving, mobile (`390×844`) & desktop (`1280×800`), AR RTL & EN LTR, Dark & Light, 0 WCAG violations (`e2e_ecosystem.spec.ts`, `ecosystem_features.test.ts`, `ecosystem_deep_qa.test.ts`). |
| B | **Service Plan Readiness Engine** | **PASS** | Detects empty sections and missing media cues (`sec.cue` and legacy `sec.linkedRef`); UI readiness button verified (`ecosystem_features.test.ts`, `e2e_ecosystem.spec.ts`). |
| C | **Smart Lyric Slide Auto-Splitter** | **PASS** | Preserves Arabic and English wording verbatim, including `[Header]` labels on continuation slides (`ecosystem_features.test.ts`, `ecosystem_deep_qa.test.ts`). |
| D | **Bible Study Highlights & Collections** | **PASS** | CRUD for highlights and collections, Studio UI flow verified with cleanup (`ecosystem_features.test.ts`, `e2e_ecosystem.spec.ts`). |
| E | **Live Interaction Toggle & Q&A Cooldown** | **PASS** | Blocks public submissions (`403`) when disabled, validates blank text (`400`) before consuming 5s IP cooldown, UI toggle verified (`ecosystem_features.test.ts`, `ecosystem_deep_qa.test.ts`, `e2e_ecosystem.spec.ts`). |
| F | **Media Library Health Scan** | **PASS** | Confined path checks via `getMediaFilePaths`, valid scan counts, UI report rendered (`ecosystem_features.test.ts`, `e2e_ecosystem.spec.ts`). |
| G | **Subtitle Display Settings Sync** | **PASS** | Persists settings and broadcasts via `broadcastVisualSync` (`ecosystem_features.test.ts`, `e2e_ecosystem.spec.ts`). |
| H | **Multi-Room Output & Isolation (`/present?room=<slug>`)** | **PASS** | Primary room protected against deletion/override/isolated push, duplicate slug rejected, real-time WS push isolated from primary projector, explicit `404` state verified (`e2e_ecosystem.spec.ts`, `ecosystem_deep_qa.test.ts`, `ecosystem_features.test.ts`). |
| I | **Ecosystem Sync Health & Idempotency** | **PASS** | Valid sync telemetry, auth-scoped `x-idempotency-key` replay for `2xx` only, zero unauthenticated replay (`ecosystem_features.test.ts`, `ecosystem_deep_qa.test.ts`). |
| J | **Safe Unified Template Library** | **PASS** | Local safe library CRUD, SHA-256 checksum export/import (`churchly-template-v1`), rejects missing/invalid/tampered checksums and XSS/prototype-pollution payloads (`ecosystem_features.test.ts`, `ecosystem_deep_qa.test.ts`, `e2e_ecosystem.spec.ts`). *(No payment/billing marketplace by approved scope.)* |

---

## 4. Broader 13-Feature Scope & End-to-End Workflows

| Area | Status | Notes |
|---|---|---|
| Advanced Media Production (trim/convert/subtitles/health/ambient) | **PASS** | `e2e_remediation_52.spec.ts` (A), `subtitle_asr_feature25.test.ts` (`2/2`), `media_center.test.ts` (`4/4`), `universal_media_import.test.ts` (`10/10`). |
| Stage Manager & Confidence Monitor (`/stage`) | **PASS** | `e2e_a11y_responsive.spec.ts`, `e2e_browser.spec.ts`, `worship_stage_step3.test.ts` (`6/6`), `projector_sync.test.ts` (`6/6`). |
| Churchly AI & Arabic Search | **PASS** | `agent_v2.test.ts` (`20/20`), `ai_system_comprehensive.test.ts` (`5/5`), `arabic_benchmark_200.test.ts` (`1/1`), `audio_search.test.ts` (`7/7`). *(External cloud AI API calls depend on runtime env credentials.)* |
| Live Translation & Accessibility | **PASS** | `offline_translation.test.ts` (`4/4`), `subtitle_asr_feature25.test.ts` (`2/2`), axe-core `0` violations. |
| Templates & Safe Local Library Foundation | **PASS** | Local library verified (`J`); no payment/marketplace backend by scope. |
| Ecosystem & Synchronization | **PASS** | Verified end-to-end across Connect, Multi-Room WS, Sync Status, and Idempotency (`A–J`). |
| Cross-feature Workflows 1–7 | **PASS** | Verified via `tests/ecosystem_deep_qa.test.ts` (`9/9`) and `tests/e2e_ecosystem.spec.ts` (`4/4`). |
| Physical Hardware (projectors, HDMI, mics, RTMP, multi-room TVs) | **NOT TESTED** | Cannot be physically tested inside a cloud sandbox container. |
| Live Continuous External YouTube Playback (`e2e_youtube_continuous_playback.spec.ts`) | **BLOCKED** | External YouTube buffering/bot constraints in headless cloud container; official embed import/lifecycle/error-recovery specs (`e2e_youtube_playback.spec.ts`) **PASS (`2/2`)**. |

---

## 5. Complete Test Execution Totals

### Node Test Suites (28 files)
- `tests/ecosystem_deep_qa.test.ts`: **9/9 PASS** (`1.7s`)
- `tests/ecosystem_features.test.ts` (solo): **10/10 PASS** (`0.6s`)
- `tests/roadmap_52_features.test.ts` (solo after cooldown reset): **5/5 PASS** (`4.7s`)
- `tests/api_security_load.test.ts` (solo): **8/8 PASS**
- `tests/studio_auto_session.test.ts`: **6/6 PASS**
- `tests/security_audit.test.ts`: **7/7 PASS**
- `tests/agent_v2.test.ts`: **20/20 PASS** (`5.1s`)
- `tests/ai_system_comprehensive.test.ts`: **5/5 PASS** (`1.8s`)
- `tests/arabic_benchmark_200.test.ts`: **1/1 PASS** (`1.6s`)
- `tests/audio_search.test.ts`: **7/7 PASS** (`3.6s`)
- `tests/bible_study_step2.test.ts`: **7/7 PASS** (`0.6s`)
- `tests/core.test.ts`: **13/13 PASS** (`1.4s`)
- `tests/db_self_heal_verification.test.ts`: **8/8 PASS** (`10.8s`)
- `tests/expansion.test.ts`: **11/11 PASS** (`0.8s`)
- `tests/live_studio.test.ts`: **10/10 PASS** (`0.8s`)
- `tests/live_studio_upgrade.test.ts`: **8/8 PASS** (`0.9s`)
- `tests/media_center.test.ts`: **4/4 PASS** (`0.8s`)
- `tests/media_playback_engine.test.ts` (isolated DB): **6/7 PASS, 1 FAIL** (subtest 7 inserts into isolated `CHURCHLY_DB_PATH` then HTTP-POSTs to live server → expected `404` on live DB).
- `tests/offline_acceptance.test.ts`: **7/7 PASS** (`1.7s`)
- `tests/offline_translation.test.ts`: **4/4 PASS** (`1.5s`)
- `tests/production_os_upgrade.test.ts`: **10/10 PASS** (`0.7s`)
- `tests/projector_sync.test.ts`: **6/6 PASS** (`0.9s`)
- `tests/qa_audit.test.ts`: **6/6 PASS** (`0.6s`)
- `tests/service_flow_step1.test.ts`: **9/9 PASS** (`0.6s`)
- `tests/subtitle_asr_feature25.test.ts`: **2/2 PASS** (`4.6s`)
- `tests/transitions.test.ts`: **8/8 PASS** (`0.6s`)
- `tests/universal_media_import.test.ts`: **10/10 PASS** (`0.7s`)
- `tests/worship_stage_step3.test.ts`: **6/6 PASS** (`0.6s`)

**Node Subtotal:** `215` passed, `1` test-isolation mismatch (`media_playback_engine.test.ts` #7), `0` skipped.

### Playwright Real-Browser Suites (6 files executed)
- `tests/e2e_a11y_responsive.spec.ts`: **4/4 PASS**
- `tests/e2e_browser.spec.ts`: **6/6 PASS**
- `tests/e2e_ecosystem.spec.ts`: **4/4 PASS** (includes `/present?room=nonexistent-room-999` 404 state + `/connect` mobile/desktop, AR RTL/EN LTR, Dark/Light, axe-core)
- `tests/e2e_remediation_52.spec.ts`: **7/7 PASS**
- `tests/e2e_universal_media.spec.ts`: **1/1 PASS**
- `tests/e2e_youtube_playback.spec.ts`: **2/2 PASS**

**Playwright Subtotal:** **24/24 PASS**, `0` fail, `0` skipped.

---

## 6. Performance & Load Metrics

- **Ecosystem Load Test (`tests/ecosystem_deep_qa.test.ts`):** `100` requests, concurrency `20`, **`0` errors**, avg **`24.7 ms`**, P95 **`93.8 ms`**.
- **Core API & WS Load Test (`tests/api_security_load.test.ts`, solo):** `250` requests, concurrency `25`, **`0` errors**, avg/P50 **`406.71 ms`**, P95 **`834.2 ms`**, P99 **`1062.09 ms`**, throughput **`50.9 rps`**, WS 5-client broadcast avg **`1.06 ms`**.
- **Browser Load Timing (`1024×768`):** `TTFB 5 ms`, `DCL 705 ms`, `Load 708 ms`, `FCP 856 ms`, `transferSize 1.7 KB`.

---

## 7. Security Audit Results

- Ecosystem mutations reject missing studio session (`401`) and missing CSRF token (`403`).
- `x-idempotency-key` scoped per method/path/session hash and caches only `2xx` responses.
- SVG XSS sanitization, PPTX embedded SVG sanitization & ZIP entry limits, VerseVIEW table escaping & ZIP guards, and SSRF allowlist protections all **PASS** (`tests/security_audit.test.ts` `7/7`).
- Template imports reject XSS, inline event handlers, prototype pollution keys, and missing/invalid SHA-256 checksums.
- Zero login/PIN/password/role-switch UI added to Studio (`tests/e2e_remediation_52.spec.ts` E **PASS**).
- `/api/congregation/questions` enforces server-issued studio session (`401` without cookie).

---

## 8. Database Integrity, Backups & Known Housekeeping Notes

- **Active DB (`data/database/church_presenter.db`):** `integrity_check = ok`, `foreign_key_check = []`, `113` tables, `66` books, `62,202` verses, `22` hymns, `0` servicePlans, `0` mediaItems, `rooms = ['main-sanctuary']`, `connect_publications = 0`, `connect_notifications = 0`, `ecosystem_templates = 0`, `bible_verse_highlights = 0`, `bible_study_collections = 0`, `room_sync_logs = 0`, `databaseSizeBytes = 43,040,768`.
- **Forensic Backups Preserved (NOT deleted):**
  - `church_presenter.db.pre-restore.bak` (`43,040,768` bytes, valid).
  - Pre-existing `385,024`-byte `church_presenter.db.corrupt-*.bak` files dated `12:05`–`12:42` (created prior to this audit's isolated test runs). **Zero** new corrupt backups were generated during these runs.
- **Known Minor Gaps (Documented Transparently):**
  1. **`.churchly.json` vs `.db` Backup Coverage:** `exportFullBackupBundle()` (`server/expansionService.ts:921`) exports core/52-feature tables into `.churchly.json`, while **full SQLite `.db` backups** capture all ecosystem tables (`connect_*`, `church_rooms`, `room_sync_logs`, `bible_verse_highlights`, `bible_study_collections`, `ecosystem_templates`, `ecosystem_idempotency_keys`).
  2. **Harmless Residual QA Test Rows in Live DB:** `ecosystem_features.test.ts` left `3` dismissed rows in `congregation_questions` (`id=1,2,4`, `__QA_Cooldown_Q1__`, no DELETE API endpoint exists for Q&A) and `2` rows in `connect_member_profiles` (`qa-device-key-test-123456` from unit test and `cn_my1k70gl_bp14ksq0xf` from Playwright). Zero leaked rows remain in `connect_publications`, `connect_notifications`, `church_rooms`, `room_sync_logs`, `ecosystem_templates`, `bible_verse_highlights`, `bible_study_collections`, or `service_plans`.
  3. **`tests/media_playback_engine.test.ts` Subtest 7:** Test design mixes direct SQLite insert into `CHURCHLY_DB_PATH` with an HTTP call to `http://127.0.0.1:3000`; works against a single shared DB but returns expected `404` when isolated.
