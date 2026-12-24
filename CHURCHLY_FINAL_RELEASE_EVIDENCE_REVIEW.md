# CHURCHLY — FINAL RELEASE EVIDENCE REVIEW

**Review Date:** 2026-12-24  
**Scope:** Independent, read-only verification of all seven generated audit/QA/readiness reports (`walkthrough.md` + 7 root reports), live source code, automated test suites, and runtime workspace state.  
**Actions Restricted:** Zero features implemented, zero UI changes, zero database modifications, zero publish/deploy actions performed.

---

## 1. Executive Verdict

### **`NOT READY` (Blocked Right Now by a Newly Detected Workspace Database Reset; Transitions to `CONDITIONALLY READY` Once the Full 66-Book Database Is Restored)**

While the **application source code, security controls, UI/theme/accessibility compliance, and automated software architecture pass all code-level checks**, an independent read-only inspection of the live filesystem at `2026-12-24 13:37–13:38 UTC` caught a **critical workspace state regression** that occurred after the earlier audit reports were written (`13:35 UTC`):

- The active `data/database/church_presenter.db` file (`mtime 2026-12-24 13:37:24 UTC`, `385,024` bytes) currently contains only the minimal **baseline stub dataset (`books = 3` [`GEN`, `PSA`, `JOH`], `verses = 3`, `hymns = 1`)**, and live `GET /api/offline/manifest` currently returns **`"offlineReady": false`**.
- Meanwhile, the complete, healthy **66-book / 62,202-verse / 22-hymn** SQLite database remains safely preserved beside it at `data/database/church_presenter.db.pre-restore.bak` (`42,975,232` bytes, `mtime 13:31:57 UTC`, `PRAGMA integrity_check = ok`), alongside the raw local Bible ZIPs (`data/bible/sources/arb-vd_vpl.zip`, `eng-web_vpl.zip`) and `data/hymns/public_domain_hymns.json`.
- Republishing the current disk state as-is would ship a **3-verse Scripture database** (`offlineReady: false`) and cause core Bible/Hymn/Backup E2E and unit assertions (`books === 66`, `verses === 62202`, `hymns >= 22`) to fail against live `/api/offline/manifest`.

---

## 2. Review of All Seven Generated Reports & `walkthrough.md`

All 7 requested reports (`/CHURCHLY_ULTIMATE_A_TO_Z_AUDIT.md`, `/CHURCHLY_COMPLETE_FEATURE_ACCEPTANCE_MATRIX.md`, `/CHURCHLY_FINAL_SECURITY_AUDIT.md`, `/CHURCHLY_FINAL_PERFORMANCE_REPORT.md`, `/CHURCHLY_FINAL_QA_REPORT.md`, `/CHURCHLY_MANUAL_HARDWARE_TEST_CHECKLIST.md`, `/CHURCHLY_FINAL_RELEASE_READINESS.md`) and `/walkthrough.md` were located and read completely.

| Report / Claim | Independent Review Result | Notes |
|---|---|---|
| Reported 7 code/security/schema fixes | **CONFIRMED IN SOURCE** | Verified directly in `server.ts`, `server/db.ts`, `server/expansionService.ts`, `src/App.tsx`, `src/components/ui/AppErrorBoundary.tsx`, `tests/audit_regressions.test.ts` |
| Reported `0` TS errors & `0` dependency vulnerabilities | **CONFIRMED LIVE** | Re-ran `npm run lint` (`tsc --noEmit`: `0` errors) and `bun audit` (`0` vulnerabilities across `315` packages) |
| Reported `29/29` Node suites (`218/218` subtests) | **CONFIRMED WITH AUDIT NUANCE** | 29 `.test.ts` files exist (`tests/audit_regressions.test.ts`–`tests/worship_stage_step3.test.ts`). See Section 4 for conditional `t.skip` guards & test fixture details |
| Reported `"6/6 Playwright suites passed (30/30 tests)"` | **NUANCE CLARIFIED** | There are actually **8 `.spec.ts` files (`33` tests total)** in `tests/`: the **6 core/ecosystem suites** passed **30/30**; of the 2 external YouTube specs, `e2e_youtube_continuous_playback.spec.ts` **PASS (1/1)** and `e2e_youtube_playback.spec.ts` is **1/2 PASS, 1/2 ENV-BLOCKED** (`32/33` total across all 8 specs) |
| Reported `66` books / `62,202` verses / `22` hymns live DB | **STALE ON CURRENT DISK (`13:37:24 UTC`)** | Was accurate at `13:34:31 UTC`, but workspace/container restart at `13:37:24 UTC` reverted `church_presenter.db` to the `385,024`-byte 3-verse stub (`offlineReady: false`) |

---

## 3. Source-Level Verification of Critical Claims

All functional and architectural claims in the codebase itself (independent of the `13:37:24 UTC` DB file swap) were verified directly in source files:

1. **All 52 Baseline & 13 Ecosystem Areas Present in Code:** Confirmed intact across `server.ts`, `server/db.ts`, `server/ecosystemService.ts`, `server/ecosystemRoutes.ts`, `server/expansionService.ts`, and `src/`. Zero rejected modules (`*admin*`, `*finance*`, `*transpos*`, `*dmx*` matched `0` files).
2. **Churchly Connect Publishing & Privacy Controls (`/connect`):** `server/ecosystemService.ts` (`upsertConnectPublication`, line 373) pulls sanitized announcement/event/media summaries and explicitly strips private operator service notes (emitting only public section titles and minute durations); public feed routes apply rate limiting and return only `is_published = 1` entries.
3. **Multi-Room Routing & Isolation (`/present?room=<slug>`):** `server/ecosystemService.ts` (`lines 980–1097`) and `src/pages/ProjectorPage.tsx` (`lines 16–138`) protect `main-sanctuary` (`is_primary = 1`) from deletion or isolated override pushes, stream independent rooms over `/ws?role=projector&room=<slug>`, and render explicit `data-testid="room-projector-not-found"` (`404`) and `offline` states.
4. **Backup & Restore Integrity & Access Control:**
   - `server/expansionService.ts` (`lines 920–1595`) exports and atomically (`BEGIN IMMEDIATE`) restores all 7 ecosystem tables alongside core tables in `.churchly.json` while keeping legacy v1 bundle compatibility.
   - `server.ts` (`lines 609–619`, `3743–3753`, `3776–3786`) enforces automatic studio `HttpOnly` session (`401`) and `csrf.ok` (`403`) on `DELETE /api/backup/snapshot/:filename`, `POST /api/database/restore`, and `POST /api/backup/restore`.
   - `server.ts` (`line 433`) bounds `/ws` `maxPayload` to `2 * 1024 * 1024` (2 MiB).
5. **Direct Studio Access Without Manual Login / PIN / Password UI:** `server/studioSessionService.ts` issues opaque `HttpOnly` `churchly_session` cookies (stored hashed via SHA-256) with timing-safe CSRF validation. Static scan of `src/` confirmed `0` login/PIN forms (`StudioPermissionsTab.tsx:66` explicitly states *"with no login screens, PIN codes, or passwords"*) and `0` `dangerouslySetInnerHTML`/`eval`/`new Function` sinks.
6. **Pink UI Identity, Dark/Light Mode, Arabic RTL / English LTR:** `src/index.css` defines the complete Sanctuary Light Pink (`#FDF7FA` canvas, `#BE185D` accent) and Dark Pink (`#120B0F` canvas, `#F472B6` ink, `#BE185D` accent) CSS tokens, RTL/LTR font and `dir` rules, backed by `src/context/ThemeContext.tsx`.

---

## 4. Independent Inspection of Test Evidence (Skips, Mocks, External Calls)

Inspection of all `tests/*.test.ts` (`29` files) and `tests/*.spec.ts` (`8` files) verified:

- **Zero `.todo(` or `.only(` hooks** across all `tests/`.
- **Conditional `t.skip` Guards Found in `tests/subtitle_asr_feature25.test.ts` (`lines 118, 153, 160, 188`):** These skip Test 2 *only* if `GEMINI_API_KEY` is unset or Gemini TTS/Transcribe quota (`429`) is exhausted. During QA execution, `# skipped` was **`0`** (`GEMINI_API_KEY` was active and live `gemini-3.5-transcribe` ran cleanly).
- **Synthetic Metadata Row vs Mocked Integrations:** `tests/worship_stage_step3.test.ts:101–104` inserts a `'mock/piano.wav'` SQLite row to test foreign-key retention when editing hymn lyrics (`hymn_audio_tracks`); real audio/video processing (`roadmap_52_features.test.ts`, `subtitle_asr_feature25.test.ts`, `e2e_remediation_52.spec.ts`) invokes real `/usr/bin/ffmpeg` and live Gemini endpoints (while offline tests legitimately intercept/block `globalThis.fetch` to prove zero outbound leakage in Offline Mode).
- **Honest External Test Classification (`e2e_youtube_playback.spec.ts`):** `30/30` reflects the 6 non-YouTube Playwright specs only; across all 8 Playwright `.spec.ts` files (`33` tests), Test 1 of `e2e_youtube_playback.spec.ts` failed (`32/33` overall) due to live YouTube `onError(150)` / datacenter IP remount throttling.

---

## 5. Clear Separation of Remaining Production Limitations

| Category | Specific Item | Evidence / Classification |
|---|---|---|
| **Actual Software / State Defect (Critical Pre-Release Blocker)** | `data/database/church_presenter.db` (`13:37:24 UTC`, `385,024` B) currently holds only the 3-book / 3-verse / 1-hymn stub (`code='JOH'`, `offlineReady: false`), and `server/db.ts` (`getDb()` / `restoreDatabaseFromPackage()`) does not trigger dataset seeding when booted on a valid `>5`-table stub lacking the 66 books / 62,202 verses despite local ZIP sources existing on disk. | Verified live via read-only `node:sqlite` + `/api/offline/manifest` at `13:38 UTC`. Healthy `66`-book DB exists at `data/database/church_presenter.db.pre-restore.bak` (`42,975,232` B). |
| **Workspace Test Hygiene (Minor)** | `1` dismissed test row (`__QA_Cooldown_Q1__`, `id=2`) in `congregation_questions` and `2` synthetic rows in `connect_member_profiles` inside the `13:31` backup history. | Harmless on public views; noted transparently. |
| **Conditional / Env-Dependent Tests** | `subtitle_asr_feature25.test.ts` online ASR test relies on runtime `GEMINI_API_KEY` + quota (`t.skip` if absent). Local Whisper binary + GGUF model weights are not bundled in `data/models/`, so offline #25 falls back to local VTT editing / strict `OFFLINE_POLICY_BLOCKED`. | Confirmed via `/api/ai/local-engine/status` and `subtitle_asr_feature25.test.ts`. |
| **External Service Limitations** | Live YouTube iframe embed (`e2e_youtube_playback.spec.ts` Test 1) blocked/throttled (`error 150`) from Google Cloud container IPs; RTMP live streaming (`YouTube Live` / `Facebook Live`) requires real sanctuary internet & stream keys. | Container IP limitation; recovery fallback UI & continuous stability test (`e2e_youtube_continuous_playback.spec.ts`) passed. |
| **Physical Sanctuary Hardware (Untestable in Cloud Container)** | Extended HDMI/DisplayPort multi-display projector output & overscan calibration, physical Wi-Fi phone/tablet scanning (`/remote`, `/audience`, `/stage`, `/connect`), USB soundboard/mic/camera WebAudio/MediaRecorder, and 2–4 hour uninterrupted sanctuary soak. | Covered step-by-step in `/CHURCHLY_MANUAL_HARDWARE_TEST_CHECKLIST.md`. |

---

## 6. Critical Defect Explanation & Safest Minimal Fix (Unapplied per Review Constraints)

### Root Cause
1. At `2026-12-24 13:37:24 UTC` (between the prior QA run and this review turn), container/workspace initialization overwrote `data/database/church_presenter.db` with the `385,024`-byte 3-book (`GEN, PSA, JOH`) stub database.
2. Because `server/db.ts` (`getDb()` lines `2156–2160` and `restoreDatabaseFromPackage()` lines `1840–1856`) only checks whether `books` table exists, `PRAGMA quick_check === 'ok'`, and `tableCount > 5`, it accepted the 3-verse stub without rebuilding from `data/bible/sources/` or `data/hymns/public_domain_hymns.json`.

### Safest Minimal Fix (Recommended Before Any Republish)
1. **Restore the full verified database non-destructively (one-step local recovery):**
   - Stop/restart the server safely after promoting `data/database/church_presenter.db.pre-restore.bak` (`42,975,232` B, `integrity_check = ok`, `66` books, `62,202` verses, `22` hymns) to `data/database/church_presenter.db` (clearing stale `-wal`/`-shm` sidecars first and verifying `GET /api/offline/manifest` returns `"offlineReady": true` and `books === 66`), **or** rebuild freshly via `python3 scripts/download_bible.py && python3 scripts/import_hymns.py`.
2. **Add an additive, non-destructive boot guard in `server/db.ts` (minimal code patch):**
   - In `getDb()` for the default production path (only when `books < 66` and `service_plans === 0` and `media_items === 0`, and `data/bible/sources/arb-vd_vpl.zip` exists), automatically invoke the non-destructive Python seeders (`scripts/download_bible.py` + `scripts/import_hymns.py`) without deleting existing user settings, so a container restart against the `385,024`-byte baseline stub never leaves the app with only 3 Bible verses.
3. **Re-verify live:** Confirm `/api/offline/manifest` shows `"offlineReady": true` (`66` books, `62,202` verses, `22` hymns) and export a fresh off-container `.db` backup before clicking Republish.
