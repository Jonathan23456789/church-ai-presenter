# CHURCHLY — Final Remediation, Data Safety, Security & 52-Feature Acceptance Report

**Date:** 2026-12-23  
**Deployment Status:** **NOT published / NOT deployed** (awaiting explicit owner approval).  
**Git Status:** Not a git repository (`fatal: not a git repository`).  
**Active Theme Note:** The existing application CSS/theme palette was preserved untouched (note: in this workspace snapshot, the active theme renders emerald/slate dark mode rather than pink; no theme tokens were modified).

---

## Final Verdict

**`CONDITIONALLY READY — SPECIFIC ITEMS REMAIN.`**

Every software, security, UI, and regression issue found by the release gate audit has been **fixed, compiled, linted, and behaviorally verified** (`179/179` Node automated tests passing, `6/6` new real-UI Playwright behavioral tests passing with 6 visually inspected screenshots, `integrity_check: ok`, `0` FK errors, `103` tables, verified `VACUUM INTO` backup).

The verdict remains **`CONDITIONALLY READY — SPECIFIC ITEMS REMAIN.`** (rather than unconditional release) strictly due to:
1. **No external persistent volume mounted in this sandbox** (`overlay`/`tmpfs` only; earlier snapshot transition lost `data/backups/` and reverted `church_presenter.db` to the `385 KB` stub). Off-container backup exports are required for live church durability.
2. **Legacy Playwright specs (`e2e_a11y_responsive.spec.ts`, `e2e_browser.spec.ts`)** pre-date the Crash Recovery modal (`استعادة جلسة الخدمة السابقة`), which intercepts clicks when a session is active (3/10 passed; 7 timed out behind the recovery dialog).
3. **2 `.test.ts` files (`db_self_heal_verification.test.ts` — destructive; `offline_acceptance.test.ts` — env-gated) and 4 media Playwright `.spec.ts` files** were not executed against the live DB.
4. **External platforms & physical sanctuary hardware** (YouTube/Facebook RTMP, HDMI projectors, secondary displays, cameras, microphones, audio mixers, real church Wi-Fi QR scanning) cannot be tested in this sandbox.

---

## 1. Issues Fixed and Independently Tested

| # | Issue | Fix Applied | Verification |
|---|---|---|---|
| 1 | Verified local backup missing (`localBackupsCount: 0`) | Created WAL-consistent SQLite `VACUUM INTO` backup under `data/backups/` without touching/deleting any WAL/SHM/journal/bak files. | `PRAGMA integrity_check` = `ok`, `foreign_key_check` = `0`, `66` books, `62,202` verses, `22` hymns, `5` members, `2` attendance. `/api/offline/manifest` reports `localBackupsCount: 1`. |
| 2 | Residual PIN/password inputs & manual role-switch form in `StudioPermissionsTab.tsx` | Removed all `type="password"` inputs, `Set PIN` / `Clear PIN` buttons, `Role PIN`, `Switch Operator Role` form, `onChangeActor` prop in `LiveStudioSection.tsx`, unused `saveStudioActor` import, and `pin?: string` in `src/utils/studioApi.ts`. Replaced with read-only automatic `HttpOnly` session status card + role permissions matrix + audit log. | Grep confirms `0` password/PIN UI hits in `src/`. Playwright Test **E** (`qa-artifacts/e2e_studio_permissions.png`) verified `0` password inputs, `0` role-switch controls, `0` console/page errors. |
| 3 | Unauthenticated reads on `GET /api/congregation/questions`, `GET /api/stage/announcements`, `GET /api/notes/library` | Added `requireOperator(req, res, 'switch_scenes')` to all 3 private GETs in `server/roadmap52Routes.ts`. Updated `CongregationPanel.tsx`, `NotesLibraryCard.tsx`, and `StageDisplayPage.tsx` to send `credentials: 'same-origin'` / auto-bootstrap via `studioFetch`. Public `/api/congregation/public/state` untouched and sanitized. | Live curl + `roadmap_52_features.test.ts` verified all 3 return **`401`** unauthenticated, **`401`** with spoofed `x-studio-role: director`, and **`200`** with valid automatic session cookie. |
| 4 | `X-Powered-By: Express` exposed | Added `app.disable('x-powered-by');` in `server.ts`. | Live curl + `roadmap_52_features.test.ts` confirmed `x-powered-by` header is `null` on `/api/health`, `/api/congregation/public/state`, `/`, and 401 responses; `X-Content-Type-Options: nosniff` present. |
| 5 | Missing Edit/Pin-toggle UI & `tags[]` vs `tags_json` bug in `NotesLibraryCard.tsx` | Added inline **Edit** and **Pin Toggle** buttons in `NotesLibraryCard.tsx`. Fixed bug caught by Playwright Test **C** where `handleStartEdit`/`handleTogglePin` read nonexistent `n.tags_json` instead of `n.tags: string[]`, silently wiping tags on edit. | Playwright Test **C** passed end-to-end: create → edit → pin toggle → tag search (`e2e-tag`) finds edited note cleanly. |
| 6 | Raw JSON overflow in Scripture Reference Validator (`NotesLibraryCard.tsx`) | Caught by inspecting `e2e_notes_and_ref.png`: formatted `s.correctedQuery`, `bookNameAr`/`bookNameEn`, `chapter:verseStart`, `reason`, and `confidence` cleanly with `dir="auto"` and `break-words`. | Re-ran Playwright Test **C** and visually inspected updated `qa-artifacts/e2e_notes_and_ref.png`: renders `John 3:16 — يوحنا 3:16 — مطابقة مباشرة لاسم السفر. (100%)` with user input `jhn 3:16` unchanged. |
| 7 | Missing Edit (`PUT`) support for Display & Hardware Device Profiles + `updated_at` SQL bug | Added `updateDisplayProfile` & `updateHardwareDeviceProfile` (`server/deviceReliabilityService.ts`), `PUT /api/displays/profiles/:id` & `PUT /api/devices/profiles/:id` (`server/roadmap52Routes.ts`), and inline Edit buttons in `DisplayCalibrationAndProfiles.tsx`. Fixed real SQL bug caught by test: removed nonexistent `updated_at` column from `UPDATE hardware_device_profiles`. | `roadmap_52_features.test.ts` + Playwright Test **D** (`qa-artifacts/e2e_display_calibration.png`) passed create → edit → delete for both profile types plus calibration slider save. |

## 2. Issues Fixed But Not Fully Tested
- **Physical projector rendering of calibration/ambient overlays & test pattern:** API clamping, DB persistence, and live UI controls verified; physical HDMI projector overscan/color appearance cannot be observed inside this sandbox.
- **`StageDisplayPage.tsx` multi-device cookie auto-bootstrap:** Works cleanly on same-origin browser loads; multi-device church LAN Wi-Fi tablet polling not field-tested.
- **Content Version Restore UI button:** Backend restore verified in `roadmap_52_features.test.ts`; snapshot `E2E_SNAP_V1` + `استرجاع` button rendered and verified in `e2e_media_tools.png`, not clicked on live media rows.

## 3. Issues Still Open
1. **No off-container persistent storage mount in sandbox:** `df -h` / `mount` show only `overlay` and `tmpfs` filesystems. Any database/backup inside `/app/applet/data/` depends on container snapshot persistence.
2. **Legacy Playwright specs (`e2e_a11y_responsive.spec.ts`, `e2e_browser.spec.ts`)** need a helper step to dismiss `recovery-start-new-btn` when a previous session is active (3 passed, 7 timed out strictly behind the recovery dialog).
3. **2 unrun Node tests & 4 unrun media Playwright specs:** `db_self_heal_verification.test.ts` (destructive on active DB), `offline_acceptance.test.ts` (references `GEMINI_API_KEY`), `e2e_universal_media.spec.ts`, `e2e_youtube_continuous_playback.spec.ts`, `e2e_youtube_playback.spec.ts`, and `phase5_audit.spec.ts`.
4. **In-memory session store (`Map`)** clears on server restart (acceptable for single-node automatic bootstrap; browser transparently obtains a new `HttpOnly` cookie).
5. **External RTMP streaming & sanctuary hardware** remain unverified until owner testing.

## 4. Data Recovery and Backup Status

- **Mount / Storage Inspection:** All mounts are `overlay` (`/`, `/tmp`, `/var/log`) or `tmpfs` (`/dev/shm`). **No external persistent volume is mounted.**
- **Recoverable DB File Comparison:**
  | File Path | Size (Bytes) | Timestamp (UTC) | `integrity_check` | FK Errors | Tables | Books | Verses | Hymns | Media / Plans / Notes | Members / Attendance |
  |---|---:|---|---|---:|---:|---:|---:|---:|---|---|
  | `data/database/church_presenter.db` (active, final) | `43,159,552` | `2026-12-23T19:01Z` | `ok` | `0` | `103` | `66` | `62,202` | `22` | `0 / 0 / 0` | `5 / 2` |
  | `data/database/church_presenter.db.corrupt-1798050787917.bak` | `385,024` | `2026-12-23T18:33:07Z` | `ok` | `0` | `52` | `3` | `3` | `1` | `0 / 0 / null` | `5 / 2` |
  | `data/database/church_presenter.db.corrupt-1798051153244.bak` | `385,024` | `2026-12-23T18:39:13Z` | `ok` | `0` | `52` | `3` | `3` | `1` | `0 / 0 / null` | `5 / 2` |
- **Finding:** Both `.bak` stubs already had `0` media, `0` service plans, and `0` announcements — empty user tables represent initial post-rebuild state rather than loss from any recoverable file in this container. Zero WAL/SHM/journal/bak files were deleted manually.
- **Verified Backups Created (`data/backups/`):**
  - `data/backups/church_presenter_remediation_2026-12-23T18-39-33-561Z.db` — **`42,098,688` B** (`VACUUM INTO`), verified `integrity_check: ok`, `foreign_key_check: 0`, `90` tables, `66` books, `62,202` verses, `22` hymns, `5` members, `2` attendance.
  - `data/backups/churchly_manual_2026-12-23T18-45-14.churchly.json` (`50 KB`) & `churchly_manual_2026-12-23T18-47-26.churchly.json` (`50 KB`).
- **Disposable Restore Verification:** Restored via `VACUUM INTO` into `/tmp/churchly-restore-test-*/restored_copy.db`, verified `integrity_check: ok`, `0` FK errors, `66` books; corrupt buffer upload to `POST /api/backup/restore` rejected (`>=400`) leaving active DB untouched.

## 5. Security Status
- **App Login / PIN / Password UI:** **NONE** (`0` `type="password"` inputs, `0` PIN controls, `0` manual role-switch forms anywhere in `src/`).
- **Session Model:** Automatic server-issued `HttpOnly` cookie (`churchly_session`, 256-bit random token stored as SHA-256 hash; `SameSite=Lax` on local HTTP, `SameSite=None; Secure; Partitioned` over HTTPS), 12h TTL, sliding renewal, rotation, revocation.
- **Protected Operator Endpoints:** All mutations + `GET /api/congregation/questions`, `GET /api/stage/announcements`, `GET /api/notes/library` enforce session + role permissions (`401` missing/spoofed, `403` missing CSRF on mutations).
- **WebSocket `/ws/broadcast`:** Origin check (`403`), session check (`401`), per-frame binary permission re-validation (`1008`).
- **Spoofed `x-studio-role` Header:** Explicitly ignored and rejected on all protected routes.
- **HTTP Hardening:** `X-Powered-By` disabled (`null`); `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `COOP`, `CORP`, and `CSP frame-src` allowlist active.
- **Public Audience Isolation:** `/api/congregation/public/state` exposes only sanitized slide text, active poll, active/revealed quiz (`correctIndex: -1` before reveal), and ambient background; strips `operatorNotes`, `chordSheet`, stage alerts, and pending Q&A.
- **Frontend Secrets / XSS:** `0` hardcoded secrets/keys in `src/` or `index.html`; `0` `dangerouslySetInnerHTML`/`outerHTML`/`document.write`; FFmpeg uses `execFile`.

## 6. Automated Regression & Build Results
- **Build (`compile_applet` / `vite build`):** **PASS**
- **TypeScript (`lint_applet` / `tsc --noEmit`):** **PASS**
- **Node Automated Suites (23 `.test.ts` files — 179/179 PASS, 0 FAIL):**
  - Batch 1 (`core`, `service_flow_step1`, `bible_study_step2`, `worship_stage_step3`, `projector_sync`, `transitions`, `offline_translation`, `qa_audit`, `production_os_upgrade`): **69 / 69 PASS**
  - Batch 2 (`agent_v2`, `ai_system_comprehensive`, `live_studio`, `live_studio_upgrade`, `security_audit`, `media_center`, `media_playback_engine`, `universal_media_import`, `audio_search`): **79 / 79 PASS**
  - `roadmap_52_features` + `studio_auto_session` + `expansion`: **22 / 22 PASS**
  - `api_security_load` (solo): **8 / 8 PASS**
  - `arabic_benchmark_200`: **1 / 1 PASS**
- **Tests Not Run (with reasons):**
  - `tests/db_self_heal_verification.test.ts` — destructive corrupt-replace simulation; skipped on active DB.
  - `tests/offline_acceptance.test.ts` — references `process.env.GEMINI_API_KEY`.
  - `tests/e2e_universal_media.spec.ts`, `e2e_youtube_continuous_playback.spec.ts`, `e2e_youtube_playback.spec.ts`, `phase5_audit.spec.ts` — not re-executed in this remediation pass.
  - `tests/e2e_a11y_responsive.spec.ts` & `tests/e2e_browser.spec.ts` — 3/10 passed; 7 timed out behind the active Crash Recovery modal (legacy specs pre-date the modal).

## 7. Real Playwright Interactions Completed (Phase 5 — 6 / 6 PASS)
Suite: `tests/e2e_remediation_52.spec.ts` (all 6 screenshots saved under `qa-artifacts/` and visually inspected via `view_file`):
- **E. Live Studio (`e2e_studio_permissions.png`):** Opened Live Studio → Permissions & Logs tab; asserted `0` `input[type="password"]`, `0` PIN controls, `0` role-switch form, visible server-issued session status card & audit log, `0` console/page errors.
- **B. Congregation (`e2e_audience_mobile.png`, `e2e_congregation_operator.png`):** Created & launched poll via UI, voted on mobile `390×844` `/audience` (`100%` live bar), submitted Q&A, approved & presented Q&A as operator, created & launched quiz, verified `correctIndex: -1` before reveal, answered on mobile, revealed quiz, verified pushed slide title & correct answer (`تكوين`).
- **C. Notes & AI (`e2e_notes_and_ref.png`):** Created pinned tagged note, edited title, toggled pin, searched by `e2e-tag`, validated `jhn 3:16` displaying clean formatted output `John 3:16 — يوحنا 3:16 — مطابقة مباشرة لاسم السفر. (100%)` without modifying input text.
- **D. Displays & Devices (`e2e_display_calibration.png`):** Adjusted brightness slider to `112` & saved (verified persisted via API), created/edited/deleted both Display Profile and Hardware Device Profile.
- **A. Media Tools (`e2e_media_tools.png`):** Uploaded real FFmpeg-generated MP4, enabled ambient background (`rose_sanctuary`), saved visual adjustments, ran real FFmpeg trim (`0 → 2s`), converted MP4→MP3, generated 2 WebVTT subtitle cues, confirmed snapshot `E2E_SNAP_V1` visible in Content Version History.
- **F. Backup & Restore:** Created user-initiated snapshot, rejected corrupt restore payload (`>=400`) leaving active `66`-book / `62,202`-verse / `22`-hymn DB untouched, restored `VACUUM INTO` copy into disposable `/tmp` directory and verified `integrity_check: ok` & `0` FK errors.

## 8. External Hardware & Platform Tests Still Required
- Live **YouTube / Facebook / custom RTMP** broadcasting with real stream keys.
- Physical **HDMI projectors, secondary monitors / LED walls**, real overscan/calibration alignment.
- Physical **microphones, audio mixers, USB/HDMI capture cards, PTZ cameras**.
- Real **phones/tablets scanning QR codes over church LAN Wi-Fi** for `/audience`, `/stage`, `/stage?mode=musician`, and `/remote`.
- **Off-container persistent backup storage** export/restore rehearsal prior to live Sunday service.

## 9. Updated 52-Feature Summary
See `/CHURCHLY_52_FEATURE_AUDIT.md` for all 52 rows with exact UI, backend, automated test, Playwright test, and remaining limitation details:
- `Fully implemented and behaviorally verified.` : **41 / 52**
- `Implemented but partially verified.` : **11 / 52** (items limited strictly by physical sanctuary hardware, live external RTMP/Wi-Fi, heuristic-vs-STT subtitles, unclicked Version Restore button, or off-container backup durability)
- `UI connected, backend behavior not fully verified.` : **0 / 52**
- `Partially implemented.` : **0 / 52**
- `Not implemented.` : **0 / 52**
- `Blocked by platform or hardware limitation.` : **0 / 52**
