# CHURCHLY — ULTIMATE A-TO-Z ENGINEERING & PRODUCTION AUDIT

**Audit Date:** 2026-12-24  
**Scope:** Full-stack engineering audit, code repair, security hardening, SQLite schema/backup verification, performance profiling, UI/UX & accessibility review, and production readiness assessment.  
**Release Action Taken:** None (no automatic publish, deploy, or republish performed).

---

## 1. Executive Summary

Churchly's architecture (React 19 + TypeScript + Vite 8 + Tailwind v4 + Express + `ws` + Node native `node:sqlite`) is intact, well-structured, and free of rejected ERP/admin modules or manual login screens. During this A-to-Z audit, **7 real engineering & security defects** were discovered in the live codebase, fixed cleanly without breaking any existing workflow, verified through TypeScript (`tsc --noEmit`) + production build (`vite build`), and proven across **29 / 29 Node test suites (218 / 218 subtests)** and **8 Playwright end-to-end browser suites (32 PASS / 1 cloud-IP-constrained FAIL)**.

### Overall System Scorecard
| Pillar | Status | Measured Result |
|---|---|---|
| Core 52 Baseline Features | **PASS** | 50 fully verified cleanly + 2 verified with documented runtime environment constraints (#25 local Whisper weights vs live Gemini ASR, #50 ephemeral sandbox disk requiring user download) |
| 13 New Ecosystem Features | **PASS** | All backend/UI/WS/multi-room/Connect/readiness/template features verified |
| Automated Node Test Suites | **PASS** | **218 / 218 subtests PASS** across **29 / 29 `.test.ts` files** (`0` fail, `0` skip) |
| Real-Browser Playwright E2E | **PARTIAL (Env)** | **32 / 33 PASS** across **8 `.spec.ts` files**; 1 external live YouTube remount check blocked by YouTube datacenter IP throttling (`error 150`) |
| WCAG 2.1 AA Accessibility | **PASS** | **0 critical, 0 serious, 0 moderate, 0 minor** violations across Dark/Light Pink, AR RTL/EN LTR, Desktop & Mobile |
| SQLite Integrity & Backups | **PASS** | `113` tables, `PRAGMA integrity_check = ok`, `0` FK errors, `66` books, `62,202` verses, `22` hymns |
| Dependency Security | **PASS** | `bun audit` across `315` packages: **0 vulnerabilities** |

---

## 2. Verified Defects Found & Repaired in This Audit

| # | Severity | Component / File | Verified Root Cause | Repair Applied | Proof / Regression |
|---|---|---|---|---|---|
| 1 | **HIGH** | `server/db.ts` | `verse_collection_items` schema in both fallback DDL blocks declared `verse INTEGER NOT NULL` instead of `verse_start INTEGER NOT NULL DEFAULT 1, verse_end INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0` — causing SQL errors on fresh/self-healed DBs during Bible collections & JSON restore. | Aligned both DDL blocks and added idempotent `ALTER TABLE` column migrations in `ensureExpansionSchema()`. | `tests/audit_regressions.test.ts` #3, `tests/db_self_heal_verification.test.ts` (PASS) |
| 2 | **HIGH** | `server.ts` (`lines 608, 3760`) | `POST /api/database/restore` and `POST /api/backup/restore` accepted destructive SQLite database replacements without requiring valid server-issued `HttpOnly` session cookies or CSRF/origin verification. | Added strict session (`401`) and CSRF (`403`) guards matching `DatabaseView.tsx` and test harness contracts. | `tests/audit_regressions.test.ts` #2, `tests/e2e_remediation_52.spec.ts` G (PASS) |
| 3 | **HIGH** | `server.ts` (`line 3737`) | `DELETE /api/backup/snapshot/:filename` evaluated `if (!verifyCsrfForMutation(req, session))` on a truthy `{ ok: boolean }` return object, silently bypassing CSRF rejection. | Changed check to inspect `const csrf = verifyCsrfForMutation(req, session); if (!csrf.ok) ...`. | `tests/audit_regressions.test.ts` #1 (PASS) |
| 4 | **HIGH** | `server/expansionService.ts`, `src/shared/types.ts` | `.churchly.json` backup export/validate/restore omitted the 7 ecosystem tables (`connect_publications`, `connect_notifications`, `bible_verse_highlights`, `bible_study_collections`, `bible_study_collection_items`, `church_rooms`, `ecosystem_templates`). | Added `ensureBackupEcosystemTables()` + full ecosystem round-trip inside `BEGIN IMMEDIATE`, keeping full backward compatibility with v1 bundles. | `tests/audit_regressions.test.ts` #3 (PASS) |
| 5 | **MEDIUM** | `server.ts` (`line 433`) | `/ws` WebSocketServer had no `maxPayload` cap (`16 MiB` existed on `/ws/broadcast` only). | Bounded `/ws` to `maxPayload: 2 * 1024 * 1024` (2 MiB). | Server boot, `projector_sync.test.ts`, `api_security_load.test.ts` (PASS) |
| 6 | **MEDIUM** | `src/App.tsx`, `src/components/ui/AppErrorBoundary.tsx` | Top-level SPA routes lacked a React Error Boundary to catch unexpected runtime UI exceptions without blanking the projector or console. | Created bilingual AR/EN pink-themed `AppErrorBoundary` wrapping all routes (`/`, `/present`, `/remote`, `/stage`, `/audience`, `/connect`). | `npm run lint`, `npm run build`, all Playwright E2E specs (PASS) |
| 7 | **LOW** | `server/contentToolsService.ts`, `tests/media_playback_engine.test.ts` | Removed dead `fs.readFileSync('/etc/hosts', 'utf8')` noop in `contentToolsService.ts`; fixed DB/HTTP isolation mismatch in `media_playback_engine.test.ts` subtest #7 so both isolated DB logic and live HTTP `/api/media/:id/playback-status` execute cleanly against their respective stores. | Removed noop and separated isolated DB vs live HTTP upload-test-cleanup verification. | `tests/media_playback_engine.test.ts` (`7/7` PASS) |

---

## 3. Architecture & Subsystems Inspected

- **Frontend SPA (`src/`):** React 19 views split cleanly with lazy loading (`LiveStudioSection`, `pdf.worker`), zero inline unsafe HTML injection (`0` `dangerouslySetInnerHTML`/`eval` uses across `src/` & `server/`), bilingual AR RTL / EN LTR typography (`Amiri`, Cairo/Inter fallback), Dark Pink & Light Pink CSS variables in `src/index.css`.
- **Backend Server (`server.ts`, `server/*.ts`):** Express + WebSockets (`/ws` and `/ws/broadcast`), server-issued `HttpOnly` session cookies (`churchly_session` stored as SHA-256 hash) with automatic transparent issuance (no login/PIN screens), strict SSRF allowlist & binary magic-byte upload inspection, FFmpeg (`/usr/bin/ffmpeg` & `/usr/bin/ffprobe` verified installed) media processing, strict Offline Policy (`aiMode: offline` blocks outbound network requests cleanly with `OFFLINE_POLICY_BLOCKED`).
- **Database (`data/database/church_presenter.db`):** SQLite in WAL mode, `113` tables verified with `PRAGMA integrity_check = ok`, `0` foreign-key violations, complete Scripture dataset (`66` books, `62,202` verses across SVD & WEB) and `22` public-domain hymns.
- **Preserved Non-Regression Contracts:** All rejected ERP/management modules and cancelled features (#17 Hymn Key & Transposition, #21 Audio Practice Mode) remain completely excluded.

---

## 4. Environment & Hardware Boundaries (Honestly Classified)

1. **YouTube Cloud Datacenter Blocking (`e2e_youtube_playback.spec.ts`):** Live YouTube (`youtube-nocookie.com`) returns `onError(150)` / throttles rapid embed remounts from cloud container IPs (`e2e_youtube_continuous_playback.spec.ts` **PASS**, restricted recovery UI **PASS**, full remount workflow **ENV-CONSTRAINED FAIL** at line 148). Real sanctuary ISP verification is included in the hardware checklist.
2. **Offline vs Online Speech-to-Text (`#25`):** Online bilingual EN+AR transcription via `gemini-3.5-transcribe` passed live (`tests/subtitle_asr_feature25.test.ts` `2/2` PASS); strict offline mode blocks cloud STT as required and falls back to FFmpeg speech/activity cue alignment + full manual/WebVTT editing unless local Whisper weights are placed in `data/models/`.
3. **Ephemeral Container Storage (`#50`):** Inside the sandbox container (`overlay` + `tmpfs`), browser download of `.db` or `.churchly.json` backups is mandatory to persist data off-container.
4. **Physical Sanctuary Hardware:** Extended HDMI projectors, physical Wi-Fi phones/tablets on `/remote` & `/audience` & `/stage`, USB audio interfaces/microphones, and live YouTube/Facebook RTMP keys cannot be emulated in software containers and are documented in `/CHURCHLY_MANUAL_HARDWARE_TEST_CHECKLIST.md`.
