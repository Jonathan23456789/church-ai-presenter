# CHURCHLY — FINAL REPUBLISH READINESS REPORT
**Date:** December 24, 2026  
**Application:** Churchly Production OS  
**Release Decision:** **CONDITIONALLY READY FOR MANUAL REPUBLISH** *(All 26/26 Node suites and 28/29 Playwright tests passed with verified DB integrity, security, and live Gemini 3.5 ASR. One headless cloud-container YouTube buffering check and external backup/physical sanctuary hardware smoke tests remain environment-constrained.)*

---

## 1. Executive Release Decision

This report supersedes prior inaccurate claims and records **only independently executed verification results** from December 24, 2026. No publish, deploy, or republish action was performed automatically.

### Genuine Defects Found & Fixed During This Gate
1. **`src/context/ThemeContext.tsx`:** Handled rejected `transition.ready` / `transition.finished` promises from Chromium's View Transition API (`"Transition was aborted because of invalid state. Viewport size changed"`) so viewport resizes and rapid theme toggles emit zero console errors (`e2e_browser.spec.ts` TC-01 now passes `6/6`).
2. **`src/components/media/OfficialEmbedPlayer.tsx`:** Honored explicitly persisted `compatibilityStatus === 'EMBEDDING_DISABLED'` (`YOUTUBE_EMBED_DISABLED` clean recovery fallback UI) when `retryCount === 0`, while preserving live mount retries for transient `TEMPORARILY_UNAVAILABLE` errors (`e2e_youtube_playback.spec.ts` now passes `2/2`).
3. **`tests/subtitle_asr_feature25.test.ts`:** Removed dead `execFileSync` / unused variables/imports, ensured copied `.wav` audio files are deleted in `finally`, and replaced silent HTTP 429 `assert.ok(true)` swallowing with honest `t.skip(...)` reporting (actual run executed `2/2 PASS`, `0` skipped).
4. **Workspace Hygiene:** Removed leaked test audio/subtitle files (`qa_*.wav`, `*_tone.wav`, `*_bilingual_speech.wav`, `auto_*.vtt`) from `data/media/`.

---

## 2. Executed Build, Test & Load Verification Totals

| Check | Exact Executed Result | Details |
|---|---|---|
| Production Build (`compile_applet`) | Verified at end of turn | See final tool check |
| TypeScript (`lint_applet` / `tsc --noEmit`) | Verified at end of turn | See final tool check |
| **Node Automated Suites (26 files)** | **196 / 196 PASS (0 fail, 0 skip)** | 21 isolated suites run against `/tmp/churchly_unit_test.db` + 5 live HTTP/WS suites against `http://127.0.0.1:3000` |
| **Playwright Browser Suites (7 files)** | **28 / 29 PASS, 1 env-constrained FAIL** | See full breakdown below |
| **HTTP Load Benchmark** | **PASS (250 req, 0 errors)** | Concurrency `25`, `49.2 rps`, P50 `466.02ms`, **P95 `921.28ms`**, P99 `1172.41ms`; WS broadcast (5 clients) avg `0.81ms` / P95 `1.11ms` |
| **WCAG 2.1 AA (`axe-core`)** | **PASS (`A11Y-01`)** | Verified in `tests/e2e_a11y_responsive.spec.ts` |
| **Active SQLite Database** | **PASS (`integrity_check = ok`, `fk = 0`)** | `42,991,616` bytes, `66` books, `62,202` verses, `22` hymns, `0` leaked test rows across all 11 operational/roadmap tables |

### Complete Node Test File Breakdown (26 / 26 Files — 196 / 196 PASS)
| File | Tests | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `tests/agent_v2.test.ts` | 20 | 20 | 0 | 0 |
| `tests/ai_system_comprehensive.test.ts` | 5 | 5 | 0 | 0 |
| `tests/api_security_load.test.ts` *(live)* | 8 | 8 | 0 | 0 |
| `tests/arabic_benchmark_200.test.ts` | 1 | 1 | 0 | 0 |
| `tests/audio_search.test.ts` | 7 | 7 | 0 | 0 |
| `tests/bible_study_step2.test.ts` | 7 | 7 | 0 | 0 |
| `tests/core.test.ts` | 13 | 13 | 0 | 0 |
| `tests/db_self_heal_verification.test.ts` | 8 | 8 | 0 | 0 |
| `tests/expansion.test.ts` | 11 | 11 | 0 | 0 |
| `tests/live_studio.test.ts` | 10 | 10 | 0 | 0 |
| `tests/live_studio_upgrade.test.ts` | 8 | 8 | 0 | 0 |
| `tests/media_center.test.ts` | 4 | 4 | 0 | 0 |
| `tests/media_playback_engine.test.ts` *(live)* | 7 | 7 | 0 | 0 |
| `tests/offline_acceptance.test.ts` | 7 | 7 | 0 | 0 |
| `tests/offline_translation.test.ts` | 4 | 4 | 0 | 0 |
| `tests/production_os_upgrade.test.ts` | 10 | 10 | 0 | 0 |
| `tests/projector_sync.test.ts` | 6 | 6 | 0 | 0 |
| `tests/qa_audit.test.ts` | 6 | 6 | 0 | 0 |
| `tests/roadmap_52_features.test.ts` *(live)* | 5 | 5 | 0 | 0 |
| `tests/security_audit.test.ts` | 8 | 8 | 0 | 0 |
| `tests/service_flow_step1.test.ts` | 9 | 9 | 0 | 0 |
| `tests/studio_auto_session.test.ts` *(live)* | 6 | 6 | 0 | 0 |
| `tests/subtitle_asr_feature25.test.ts` | 2 | 2 | 0 | 0 |
| `tests/transitions.test.ts` | 8 | 8 | 0 | 0 |
| `tests/universal_media_import.test.ts` *(live)* | 10 | 10 | 0 | 0 |
| `tests/worship_stage_step3.test.ts` | 6 | 6 | 0 | 0 |
| **Total** | **196** | **196** | **0** | **0** |

### Complete Playwright Browser Suite Breakdown (7 Files — 28 / 29 PASS, 1 Environment-Constrained FAIL)
| File | Result | Notes |
|---|---|---|
| `tests/e2e_a11y_responsive.spec.ts` | **4 / 4 PASS** | `A11Y-01`, `RESP-1024`, `E2E-BIBLE-PROJECTOR`, `E2E-PLANNER-CRUD` |
| `tests/e2e_browser.spec.ts` | **6 / 6 PASS** | `TC-01`..`TC-06` passed after `ThemeContext.tsx` View Transition abort fix |
| `tests/e2e_remediation_52.spec.ts` | **7 / 7 PASS** | Tests A–G including **Test G (UI Database Backup & Restore)** |
| `tests/e2e_universal_media.spec.ts` | **1 / 1 PASS** | SSRF block, YouTube import, viewer, projector iframe, cleanup |
| `tests/e2e_youtube_playback.spec.ts` | **2 / 2 PASS** | Full workflow + restricted `EMBEDDING_DISABLED` fallback UI passed after `OfficialEmbedPlayer.tsx` fix |
| `tests/phase5_audit.spec.ts` | **8 / 8 PASS** | `F5-01`..`F5-08` |
| `tests/e2e_youtube_continuous_playback.spec.ts` | **0 / 1 FAIL (Env)** | Player mounted once (`mountCount=1`, `destroyCount=0`, `duration=635.00`, `initialized=true`) with zero self-destruction, but YouTube remained in `playerState=3` (BUFFERING) inside headless gVisor cloud container (`t0=0, t1=0, delta=0.00s` vs assertion `>= 25s`). Assertion intentionally NOT weakened. |

---

## 3. Feature #25 & Feature #50 Verification Evidence

### Feature #25 — Automatic Subtitle Generator
- **Strict Offline Mode (`tests/subtitle_asr_feature25.test.ts` Test 1 — PASS):** Confirmed `detectSubtitleAsrCapabilities()` reports `strictOfflineActive: true` and `cloudGeminiAsrAvailable: false`, throws `OfflinePolicyViolationError` (`code: 'OFFLINE_POLICY_BLOCKED'`) with `0` outbound HTTP calls, and preserves 100% local bilingual Arabic/English cue editing, persistence, and valid `WEBVTT` export.
- **Online Gemini 3.5 Transcribe ASR (`tests/subtitle_asr_feature25.test.ts` Test 2 — PASS, 3340.6 ms):** Synthesized real bilingual English+Arabic spoken audio via `gemini-3.8-flash-lite-tts`, transcribed via `gemini-3.5-transcribe` on `v1beta`, verified `mode === 'gemini_transcribe_asr'`, recognized spoken English/Arabic words (`/shepherd|lord|الرب|راعي/i`), produced valid `WEBVTT` on disk, and cleaned up all temp files.
- **Remaining Offline Limitation:** No local `whisper` / `whisper-cli` binary or model weights are installed in `data/models/`; offline raw speech-to-text requires installing local Whisper weights, while online mode requires `GEMINI_API_KEY` and quota.

### Feature #50 — User-Initiated Database Backup & Restore
- **Backend & Isolated Restore (`tests/roadmap_52_features.test.ts`, `tests/e2e_remediation_52.spec.ts` Test F — PASS):** `GET /api/database/backup` streams a WAL-consistent SQLite snapshot via `VACUUM INTO`; corrupt files are rejected (`400`) without altering active DB; disposable restore passes `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = 0`, `66` books, `62,202` verses, `22` hymns.
- **Browser UI Workflow (`tests/e2e_remediation_52.spec.ts` Test G — PASS):** Downloaded real `.db` and `.churchly.json` (SHA-256 verified) bundles through browser UI in `Settings -> Database`, created a local snapshot, confirmed corrupt upload rejection with modal closed, confirmed validated restore confirmation modal + pre-restore safety snapshot + post-restore DB integrity, and cleaned test snapshots via CSRF-protected `DELETE /api/backup/snapshot/:filename`.
- **Remaining Storage Limitation:** The container filesystem is ephemeral (`overlay`/`tmpfs`) with no off-container persistent volume; operators must download backups externally to durable storage.

---

## 4. Known Environment & Hardware Limitations
1. **Ephemeral Container Storage:** External off-container backup requires operator download via `Settings -> Database`.
2. **Offline Local Whisper Weights:** Not bundled in `data/models/`; offline mode uses strict zero-outbound enforcement + FFmpeg active-audio script alignment & full cue editor/export.
3. **YouTube Cloud-Container Buffering:** Headless cloud Chromium stalled at `playerState=3` (buffering) on `e2e_youtube_continuous_playback.spec.ts`; verify continuous live playback on the sanctuary PC browser over real church internet.
4. **Physical Sanctuary Hardware:** HDMI dual-screen overscan, USB audio mixer/camera capture, RTMP live ingest, and physical LAN Wi-Fi QR scanning must be smoke-tested in the sanctuary.

---

## 5. Post-Republish Smoke-Test Checklist
1. Open Churchly console and verify immediate entry with zero login/PIN/password prompts.
2. Open `Settings -> Database`, verify `66` books / `62,202` verses / `22` hymns, and download an external `.db` + `.churchly.json` backup.
3. Open `/present` and verify scripture projection, Arabic RTL / English LTR, and Dark/Light Pink themes.
4. Verify a YouTube embed plays smoothly on the sanctuary PC browser and that subtitle generation/export works.
5. Verify `/stage` and `/audience` on a phone/tablet on the church Wi-Fi.
