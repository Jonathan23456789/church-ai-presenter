# CHURCHLY — 52-Feature Implementation Plan

Ordered strictly by Phase 4 priorities (data safety → security → core workflows → new approved modules → reliability → QA). Zero rejected/excluded features will be added.

## Priority 1 — Database Safety & Atomic Backup/Restore (#50)
- Fix `server/db.ts` `restoreDatabaseBuffer()`: WAL-consistent `VACUUM INTO` pre-restore backup + temp file + `fsync` + atomic `os.replace` + directory `fsync` + automatic rollback on failure.
- Ensure `auto_backup_enabled` defaults strictly to `false` (no scheduled auto backup by default).
- Create verified recovery backup `data/backups/church_presenter_2026-12-23_verified.db` (already done and verified).

## Priority 2 — Group 4: Media, Content & Version History (#20, #21, #23, #24, #25, #27)
- Add `server/contentToolsService.ts` + additive SQLite tables (`content_versions`, `media_editor_settings`):
  - **#21 Video Trimming:** real FFmpeg `-ss`/`-to` trim (`POST /api/media/:id/trim`) producing a new registered media item cleanly with bounds validation.
  - **#24 Media Conversion Engine:** real FFmpeg conversion (`POST /api/media/:id/convert`) supporting `mp4`, `webm`, `mp3`, `wav` with safe allowlisted arguments and zero shell injection (`execFile`).
  - **#20 Advanced Media Editor:** per-media non-destructive adjustment metadata (crop aspect, brightness, contrast, saturation, flip, volume gain, playback rate) persisted in SQLite and applied in viewer/projector.
  - **#25 Automatic Subtitle Generator:** real WebVTT generator (`POST /api/media/:id/subtitles/auto-generate`) turning structured lyrics/transcript + total duration into timed WebVTT cues attached to the media item.
  - **#23 Background Visual Engine:** sanctuary ambient background presets (motion gradient, slow drift, subtle shimmer, static sanctuary dark) synced to `/present`.
  - **#27 Content Version History:** automatic & manual snapshot + restore for hymns, announcements, and notes (`GET/POST /api/versions`, `POST /api/versions/:id/restore`).

## Priority 3 — Group 5: Congregation Interaction (#29–#35)
- Add `server/congregationService.ts` + additive SQLite tables (`congregation_polls`, `congregation_poll_votes`, `congregation_questions`, `congregation_quizzes`, `congregation_quiz_responses`):
  - **#29 Hub + #31 QR Code Access:** real offline SVG/data-URL QR code (`qrcode` package) for `/audience`.
  - **#30 Live Polls & Questions:** create/launch/vote/close polls (deduplicated per anonymous browser client ID), moderated Q&A submission & approval queue.
  - **#32 Digital Bible Access:** mobile-first read-only Bible reader inside `/audience` (SVD & WEB, 66 books).
  - **#33 Live Lyrics Access:** sanitized real-time synced current slide lyrics (strips all private notes, cues, and chords!).
  - **#34 Interactive Scripture Quiz:** multiple-choice quiz with reference reveal and live accuracy tally.
  - **#35 Congregation Response Slides:** push active poll results, approved question, or quiz answer directly onto `/present`.
- Add `/audience` public mobile page (`src/pages/AudiencePage.tsx`) + Operator panel (`src/components/CongregationPanel.tsx`).

## Priority 4 — Group 6: Unified QR Device Workspace (#36–#40)
- Add Stage Announcements backend (`stage_announcements` via `server/congregationService.ts` or `server/serviceFlowService.ts`) — strictly isolated from `/present`.
- Add shared compact mode switcher bar (`src/components/UnifiedDeviceBar.tsx`) linking `/stage` (Confidence Monitor / Speaker Notes & Timer / Next Slide / Stage Announcements), `/stage?mode=musician`, and `/remote`.

## Priority 5 — Group 7: Notes Library & Reference Validation (#6, #42, #43, #44)
- Extend `live_service_notes` additively with `category`, `tags_json`, `is_pinned`, `updated_at` (non-destructive `ALTER TABLE` checks).
- Add safe search across title, body, category, and tags + safe structured formatting preview (no `dangerouslySetInnerHTML`) + reference validation helper using `/api/content-ai/correct-reference`.

## Priority 6 — Group 8: Displays, Hardware Profiles, Offline Sync & Performance (#46–#49, #52)
- Add `display_profiles`, `hardware_device_profiles` SQLite tables and calibration config (`marginPct`, `scalePct`, `offsetX`, `offsetY`, `brightness`, `contrast`, `showTestPattern`) applied live on `/present` (`ProjectorPage.tsx`).
- Add `GET /api/offline/manifest` (SHA-256 dataset & media inventory + offline readiness check) and expand `/api/system/health` with live DB query latency, WS client counts, and memory trend.
- Wire crisp UI controls in `MultiDisplayPanel.tsx` and `DatabaseView.tsx` preserving the PINK design system and AR RTL / EN LTR.

## Priority 7 — Security, Automated Tests & Complete QA
- Enforce automatic server-issued session + CSRF on all new operator mutating endpoints while keeping read-only `/audience` congregation endpoints safely rate-limited/validated with zero login UI and zero private-data leakage.
- Add comprehensive automated test suite `tests/roadmap_52_features.test.ts` covering Groups 4–8 + atomic backup/restore.
- Run `compile_applet`, `lint_applet`, full existing + new automated tests, and Playwright E2E across desktop & mobile (`/`, `/present`, `/stage`, `/stage?mode=musician`, `/remote`, `/audience`).
