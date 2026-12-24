# CHURCHLY — Final Release Gate & Acceptance Report

**Audit Date:** 2026-12-23  
**Phase:** Final 52-Feature Completion, Behavioral Verification & Acceptance Gate  
**Deployment Status:** **NOT published / NOT deployed / NOT republished** (awaiting explicit owner approval)  
**Git State:** Not a git repository (`fatal: not a git repository`)

---

## Final Production-Readiness Verdict

**`CONDITIONALLY READY FOR ACCEPTANCE`**

Software implementation, WCAG 2.1 AA color contrast (`0` critical / `0` serious in Dark Pink and Light Pink), security boundaries, and all automated software checks are complete and verified. Churchly is classified as **`CONDITIONALLY READY FOR ACCEPTANCE`** (rather than unconditional field sign-off) because of three real environment constraints that must be verified by the church operator on sanctuary hardware:
1. **Off-container persistent database backup export** cannot be stored outside this ephemeral `overlay`/`tmpfs` container without manual download via `GET /api/database/backup`.
2. **Full audio-to-text ASR** (#25) requires placing local Whisper model weights in `data/models` or configuring online `GEMINI_API_KEY`; in strict offline mode without model weights, #25 provides FFmpeg audio-activity cue alignment + manual/VTT cue editing + export + `/present` WebVTT rendering.
3. **Physical sanctuary hardware & external internet links** (YouTube/Facebook RTMP keys, HDMI projectors/overscan, microphones/mixers/capture cards, mobile QR scanning over church Wi-Fi, YouTube embed playback from church internet IP — container IP hits YouTube error `150`, and multi-hour service soak) require owner sanctuary verification.

---

## 1. Exact 52-Feature Summary
- **Fully implemented and behaviorally verified:** **50 / 52** *(upgraded #23, #27, #31, #39, #46, #48, #52 in this phase)*
- **Implemented but partially verified:** **2 / 52** *(#25 Automatic Subtitle Generator — FFmpeg alignment, VTT editor/export & `/present` rendering verified, offline Whisper ASR weights/Gemini API key absent; #50 User-Initiated Database Backup & Restore — validation, download & isolated `/tmp` restore verified, external off-container persistent storage requires browser download)*
- **UI connected, backend behavior not fully verified:** **0 / 52**
- **Partially implemented:** **0 / 52**
- **Not implemented:** **0 / 52**
- **Blocked by platform or hardware limitation:** **0 / 52**

See `/CHURCHLY_52_FEATURE_AUDIT.md` for the full 52-row behavioral evidence table.

---

## 2. Database & Backup Verification
- **Container Mount Reality:** `overlay` (`/`) + `tmpfs` (`/dev/shm`) — no external persistent disk mounted inside container. **Download `GET /api/database/backup` before live church deployment.**
- **Active Database:** `data/database/church_presenter.db` (`42,414,080 B`, SHA-256 `55806c97b18a625e3756812a7ac73d3e9ce3689f71cf18d0c03c10280829cab1`, `PRAGMA integrity_check: ok`, `PRAGMA foreign_key_check: []` (`0` errors), `103` tables, `66` books, `62,202` verses (`SVD: 31,104`, `WEB: 31,098`), `22` hymns / `65` slides, `0` residual `QA_`/`E2E_` test rows).
- **Local Verified Backup Snapshot:** `data/backups/church_presenter_remediation_2026-12-23T18-39-33-561Z.db` (`42,098,688 B`, `VACUUM INTO`, `ok`, `0` FK errors).
- **Safe SQLite Validation & Restore:** `/api/backup/validate` executes full `PRAGMA integrity_check` + `PRAGMA foreign_key_check` + schema table checks on an isolated `os.tmpdir()` copy; corrupt payloads return `400` without touching active DB (`tests/roadmap_52_features.test.ts` + `tests/e2e_remediation_52.spec.ts` + `tests/db_self_heal_verification.test.ts`).

---

## 3. WCAG 2.1 AA Contrast & Visual Identity (Pink UI)
- **`axe-core` Audit:** **`0` critical, `0` serious violations** across ALL views (`Live Control`, `Bible & Hymns`, `Presentations`, `Media & Planner`, `AI Assistant`, `Live Studio`, `Settings`, `/stage`, `/remote`) in **Dark Pink** AND **Light Pink** modes.
- **Approved Pink UI Preserved & Inspected (`qa-artifacts/`):** Verified screenshots for desktop Dark/Light Pink (AR RTL & EN LTR), mobile `390×844` (`/audience` & console), `/present`, `MediaToolsPanel`, `DisplayCalibrationAndProfiles`, `CongregationPanel`, `NotesLibraryCard`, and `Live Studio` Permissions.

---

## 4. Security Verification Summary
- Automatic server-issued `HttpOnly` sessions (`churchly_session`, SHA-256 hashed server-side) — **PASS** (zero login screens, PIN codes, passwords, or role-switch UI).
- CSRF protection (`x-studio-csrf` via `crypto.timingSafeEqual`) & strict `Origin` validation on all operator mutations — **PASS**.
- Private operator GET endpoints (`/api/congregation/questions`, `/api/stage/announcements`, `/api/notes/library`) reject unauthenticated requests (`401`) — **PASS**.
- Audience QR link (`#31`) issues HMAC/random 24h token (`?token=...`) validated via `timingSafeEqual`; expired/rotated tokens return `401 QR_TOKEN_INVALID` with mobile Reconnect recovery UI — **PASS**.
- Public `/api/congregation/public/state` & `/present` projector state strictly exclude private operator notes, chord sheets, unpublished quiz answers (`correctIndex: -1`), and internal stage announcements — **PASS**.
- WebSocket `/ws/broadcast` auth/origin checks, `X-Powered-By` disabled, `nosniff`, `Referrer-Policy`, `COOP`, `CORP`, and `CSP frame-src` — **PASS**.

---

## 5. Operator Sanctuary Verification Checklist (Required Before Live Sunday Use)
1. Download a backup via Settings -> Backup (`GET /api/database/backup`) and store it on an external USB/cloud drive outside the container.
2. Verify live YouTube embed playback from the church's real internet connection (`e2e_youtube_playback.spec.ts` hit YouTube IP error `150` from the cloud datacenter IP).
3. Test RTMP destinations with real church stream keys (YouTube Live / Facebook Live / custom RTMP).
4. Test physical HDMI secondary projector window (`/present`), screen calibration (`offsetX`/`offsetY`/margin), audio mixer routing, microphones/cameras, and mobile LAN QR scanning (`/audience`, `/remote`, `/stage`).
5. Optionally add local Whisper weights to `data/models` or configure `GEMINI_API_KEY` if full speech-to-text transcription (beyond audio-activity VTT alignment) is needed.
