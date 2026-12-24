# CHURCHLY — QA Verification Report (December 24, 2026)

## 1. Executed Test Summary
- **Node automated suites:** **196 / 196 PASS** across **26 / 26** `.test.ts` files (`0` fail, `0` skip).
  - 21 isolated suites ran sequentially with `CHURCHLY_DB_PATH=/tmp/churchly_unit_test.db` so they never collided with the live server WAL database.
  - 5 live HTTP/WS suites (`studio_auto_session.test.ts`, `media_playback_engine.test.ts`, `universal_media_import.test.ts`, `roadmap_52_features.test.ts`, `api_security_load.test.ts`) ran sequentially against `http://127.0.0.1:3000`.
- **Playwright E2E suites:** **28 / 29 PASS, 1 environment-constrained FAIL** across **7** `.spec.ts` files:
  - `e2e_a11y_responsive.spec.ts`: **4 / 4 PASS**
  - `e2e_browser.spec.ts`: **6 / 6 PASS** *(fixed `ThemeContext.tsx` View Transition abort rejection)*
  - `e2e_remediation_52.spec.ts`: **7 / 7 PASS** *(including new Test G: UI Database Backup & Restore)*
  - `e2e_universal_media.spec.ts`: **1 / 1 PASS**
  - `e2e_youtube_playback.spec.ts`: **2 / 2 PASS** *(fixed `OfficialEmbedPlayer.tsx` to honor persisted `EMBEDDING_DISABLED`)*
  - `phase5_audit.spec.ts`: **8 / 8 PASS**
  - `e2e_youtube_continuous_playback.spec.ts`: **0 / 1 FAIL (env)** — player mounted once (`mountCount=1`, `destroyCount=0`, `iframeCount=1`, `duration=635.00`, `initialized=true`) with zero self-destruction; headless gVisor container stalled in YouTube `playerState=3` buffering (`delta=0.00s` vs `>= 25s`). Assertion was intentionally preserved unweakened.

## 2. HTTP & WebSocket Load Benchmark (`api_security_load.test.ts`)
- Requests: `250`, concurrency: `25`, errors: `0` (`0%`)
- Throughput: `49.2 rps`
- Latency: Min `6.6ms`, Median P50 `466.02ms`, **P95 `921.28ms`**, P99 `1172.41ms`, Max `1735.94ms`
- WebSocket broadcast (5 clients): Avg `0.81ms`, P95 `1.11ms`

## 3. Feature #25 Live Bilingual ASR Run (`subtitle_asr_feature25.test.ts`)
- Test 1 (Strict Offline Mode): **PASS** (`275.3ms`) — `OFFLINE_POLICY_BLOCKED`, `0` outbound HTTP requests, Arabic+English cue save/reload, valid `WEBVTT`.
- Test 2 (Live Gemini 3.5 Transcribe): **PASS** (`3340.6ms`) — synthesized English+Arabic spoken clip via `gemini-3.8-flash-lite-tts`, transcribed via `gemini-3.5-transcribe` on `v1beta`, matched `/shepherd|lord|الرب|راعي/i`, produced valid `WEBVTT` on disk, cleaned up temp artifacts.

## 4. Database Integrity & Hygiene
- `GET /api/offline/manifest`: `databaseIntegrity: "ok"`, `databaseSizeBytes: 42991616`, `localBackupsCount: 0`
- Verified via `GET /api/database/backup` read-only check: `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = 0`
- Core seed counts: `books: 66`, `verses: 62202`, `hymns: 22`
- Operational/roadmap table counts: `0` leaked test rows in all 11 checked tables (`media_items`, `service_plans`, `announcements`, `live_service_notes`, `congregation_polls`, `congregation_questions`, `congregation_quizzes`, `stage_announcements`, `content_versions`, `display_profiles`, `hardware_device_profiles`).
- `ai_mode` setting: `'hybrid'` (normalizes to `'offline'` in `offlinePolicyManager.ts`, so Strict Offline Policy is active by default).
- Cleaned leaked QA media/subtitle files from `data/media/` and `/tmp/churchly_unit_test.db*`.

## 5. Remaining Constraints
1. Ephemeral container filesystem (`overlay`/`tmpfs`) — external backup requires operator download via `Settings -> Database`.
2. Local Whisper weights absent from `data/models/` — offline mode supports strict blocking + FFmpeg audio-activity script alignment & full cue editor/export.
3. Cloud container IP cannot sustain 25s YouTube buffering in headless Chromium; confirm continuous YouTube playback on sanctuary PC.
4. Physical sanctuary hardware (HDMI projector, USB audio/camera, RTMP ingest, LAN QR Wi-Fi) remains for on-site verification.
